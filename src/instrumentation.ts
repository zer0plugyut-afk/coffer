/**
 * Starts Coffer's background workers next to the Next.js server, each as its own Node process with the server's
 * variables, so they run wherever the app runs (Railway included) without a custom start command:
 *  - scripts/earn-worker.mjs: the Earn batcher (skip with COFFER_EARN_WORKER=off)
 *  - scripts/maker-bot.mjs: the market maker bot (skip with COFFER_MAKER_BOT=off)
 * A worker that crashes restarts after 30 s. A worker exits on its own when its keys aren't set.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const g = globalThis as { __cofferWorkers?: boolean };
  if (g.__cofferWorkers) return;
  g.__cofferWorkers = true;
  const { spawn } = await import("node:child_process");
  const { join } = await import("node:path");
  const workers: [string, string][] = [
    ["earn-worker.mjs", "COFFER_EARN_WORKER"],
    ["maker-bot.mjs", "COFFER_MAKER_BOT"],
    ["borrow-worker.mjs", "COFFER_BORROW_WORKER"],
  ];
  for (const [file, flag] of workers) {
    if (process.env[flag] === "off") continue;
    const script = join(process.cwd(), "scripts", file);
    const start = () => {
      const child = spawn(process.execPath, ["--experimental-strip-types", "--disable-warning=ExperimentalWarning", script], {
        stdio: "inherit",
        env: { ...process.env, COFFER_BOT_BASE_URL: process.env.COFFER_BOT_BASE_URL ?? `http://127.0.0.1:${process.env.PORT ?? 3000}` },
      });
      child.on("exit", (code) => {
        if (code) {
          console.error(`[${file}] exited with code ${code}; restarting in 30 s`);
          setTimeout(start, 30_000);
        }
      });
    };
    start();
  }
}
