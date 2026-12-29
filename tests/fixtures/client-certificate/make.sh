#!/bin/sh
# Makes this folder's stand-in certificates again: ./make.sh <folder with certutil and pk12util>
# The database holds one client certificate and trusts the authority that also
# signed the site's, so Chromium on Linux, given a home holding it, has a
# certificate the site takes. pkcs11.txt is left out because it names the
# folder it was made in; Chromium makes its own.
# Use tools of NSS 3.90 to 3.101: later ones keep trust as PKCS#11 3.2 trust
# objects, which the NSS an LTS Linux carries does not read, so Chromium there
# would refuse the site's own certificate before any question.
set -eu
nss=$1
cd "$(dirname "$0")"
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
cat > "$work/ca.cnf" <<CNF
[req]
distinguished_name=dn
x509_extensions=v
prompt=no
[dn]
CN=Stand-in site authority
[v]
basicConstraints=critical,CA:TRUE
keyUsage=critical,keyCertSign,cRLSign
subjectKeyIdentifier=hash
CNF
openssl req -x509 -newkey rsa:2048 -nodes -keyout "$work/ca.key" -out ca.pem -days 36500 -config "$work/ca.cnf"
signed() {
  printf '%s\n' basicConstraints=CA:FALSE authorityKeyIdentifier=keyid "$3" "${4:-}" > "$work/ext"
  openssl req -new -newkey rsa:2048 -nodes -keyout "$work/$1.key" -out "$work/$1.csr" -subj "/CN=$2"
  openssl x509 -req -in "$work/$1.csr" -CA ca.pem -CAkey "$work/ca.key" -set_serial "$5" -out "$work/$1.pem" -days 36500 -extfile "$work/ext"
  openssl pkcs12 -export -inkey "$work/$1.key" -in "$work/$1.pem" -name "$1" -out "$work/$1.p12" -passout pass:
}
signed site localhost extendedKeyUsage=serverAuth subjectAltName=DNS:localhost 1
signed person "Stand-in person" extendedKeyUsage=clientAuth "" 2
cp "$work/site.p12" site.p12
"$nss/certutil" -N -d "sql:$work" --empty-password
"$nss/certutil" -A -d "sql:$work" -n authority -t CT,C,C -i ca.pem
"$nss/pk12util" -i "$work/person.p12" -d "sql:$work" -W ""
cp "$work/cert9.db" "$work/key4.db" .
# An older trust object's class is 0xCE534353 (CKO_NSS_TRUST), a later one's 0x0B.
[ "$(sqlite3 cert9.db "select count(*) from nssPublic where hex(a0) = 'CE534353'")" = 1 ]
chmod 644 ca.pem site.p12 cert9.db key4.db
