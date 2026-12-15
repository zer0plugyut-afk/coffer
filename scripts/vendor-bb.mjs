// Copies bb.js's prebuilt browser bundle into public/vendor/bb so it loads as native ESM with its wasm worker beside it.
import { cpSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";

const sdkDir = join(process.cwd(), "node_modules/stellar-confidential-token-sdk");
const candidates = [join(sdkDir, "node_modules/@aztec/bb.js/dest/browser"), join(process.cwd(), "node_modules/@aztec/bb.js/dest/browser")];
const src = candidates.find((p) => existsSync(join(p, "index.js")));
if (!src) throw new Error("bb.js browser bundle not found");
const out = join(process.cwd(), "public/vendor/bb");
rmSync(out, { recursive: true, force: true });
cpSync(src, out, { recursive: true });
console.log("vendored bb.js browser bundle");
