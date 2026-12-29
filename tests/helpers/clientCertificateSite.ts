import { copyFileSync, mkdirSync, readFileSync } from "node:fs";
import { createServer } from "node:https";
import { join } from "node:path";
import type { TLSSocket } from "node:tls";

const FIXTURE = join(import.meta.dirname, "../fixtures/client-certificate");

/**
 * A site on this computer that opens only for a client certificate
 * (outside request #2029), as each engine's own test opens it. `presented`
 * counts the connections that brought one.
 */
export async function clientCertificateSite(): Promise<{
  url: string;
  port: number;
  presented: () => number;
  close: () => Promise<void>;
}> {
  let presented = 0;
  const server = createServer(
    {
      pfx: readFileSync(join(FIXTURE, "site.p12")),
      passphrase: "",
      ca: readFileSync(join(FIXTURE, "ca.pem")),
      requestCert: true,
      rejectUnauthorized: true,
    },
    (_request, response) => {
      response.writeHead(200, { "content-type": "text/html" });
      response.end("<!doctype html><title>Members</title><p>members only</p>");
    },
  );
  server.on("secureConnection", (socket: TLSSocket) => {
    if (socket.getPeerCertificate().subject) presented += 1;
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as { port: number };
  return {
    url: `https://localhost:${port}/`,
    port,
    presented: () => presented,
    close: () =>
      new Promise((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      }),
  };
}

/**
 * Gives a Chromium on Linux whose home this is the stand-in client
 * certificate the site takes, and trust in the site's own: it reads both from
 * a database in its home, never from the computer.
 * @journey-area src/main/host/taskBrowser.ts
 */
export function holdStandInCertificate(home: string): void {
  const database = join(home, ".pki", "nssdb");
  mkdirSync(database, { recursive: true, mode: 0o700 });
  for (const file of ["cert9.db", "key4.db"]) {
    copyFileSync(join(FIXTURE, file), join(database, file));
  }
}
