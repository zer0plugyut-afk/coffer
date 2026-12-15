/**
 * bb.js (the UltraHonk prover) is served intact from /vendor/bb and loaded as native ESM, because it spawns its
 * wasm worker relative to its own URL, which breaks once a bundler moves it into a hashed chunk.
 */
import { setUltraHonkBackendLoader } from "stellar-confidential-token-sdk";

let registered = false;
let nativeImport: ((url: string) => Promise<Record<string, unknown>>) | undefined;

export function ensureBrowserProver(): void {
  if (registered || typeof window === "undefined") return;
  registered = true;
  setUltraHonkBackendLoader(async () => {
    nativeImport ??= new Function("url", "return import(url)") as (url: string) => Promise<Record<string, unknown>>;
    const mod = await nativeImport("/vendor/bb/index.js");
    return mod.UltraHonkBackend as never;
  });
}
