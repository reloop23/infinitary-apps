// Diagnostic only: logs every node:fs touch of a phone generated file under the checkout, with the test that made it.
const fs = require("node:fs");
const path = require("node:path");
const { syncBuiltinESMExports } = require("node:module");
const { fileURLToPath } = require("node:url");
const root = process.env.PHONE_TRACE_ROOT;
const out = process.env.PHONE_TRACE_OUT;
if (root && out) {
  const globs = JSON.parse(process.env.PHONE_TRACE_GLOBS);
  const patterns = globs.map((g) => new RegExp("^" + g.split(/(\*\*\/|\*\*|\*)/).map((p) =>
    p === "**/" ? "(?:.*/)?" : p === "**" ? ".*" : p === "*" ? "[^/]*" : p.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join("") + "$"));
  const append = fs.appendFileSync, exists = fs.existsSync;
  let busy = false;
  const note = (fn, value) => {
    if (busy) return;
    busy = true;
    try {
      let p = typeof value === "string" ? value : value instanceof URL ? fileURLToPath(value) : Buffer.isBuffer(value) ? value.toString() : undefined;
      if (p === undefined) return;
      if (p.startsWith("file://")) p = fileURLToPath(p);
      const rel = path.relative(root, path.resolve(p.replace(/\?.*$/, "")));
      if (!/^(ios|android)\//.test(rel) || !patterns.some((each) => each.test(rel))) return;
      const test = globalThis.__vitest_worker__?.filepath;
      append(out, JSON.stringify({ fn, rel, there: exists(p), test: test && path.relative(root, test), pid: process.pid,
        argv: process.argv.slice(1, 4), stack: new Error().stack.split("\n").slice(3, 14).filter((l) => !/node_modules|node:/.test(l)).map((l) => l.trim()) }) + "\n");
    } catch {} finally { busy = false; }
  };
  const wrap = (target, names, tag) => {
    for (const name of names) {
      const real = target[name];
      if (typeof real !== "function") continue;
      const patched = function (...args) { note(tag + name, args[0]); return Reflect.apply(real, this, args); };
      Object.defineProperties(patched, Object.getOwnPropertyDescriptors(real));
      target[name] = patched;
    }
  };
  const names = ["readFileSync", "existsSync", "statSync", "lstatSync", "openSync", "accessSync", "copyFileSync", "createReadStream",
    "readFile", "stat", "lstat", "open", "access", "copyFile", "writeFileSync", "writeFile"];
  wrap(fs, names, "");
  wrap(fs.promises, ["readFile", "stat", "lstat", "open", "access", "copyFile", "writeFile"], "promises.");
  syncBuiltinESMExports();
}
