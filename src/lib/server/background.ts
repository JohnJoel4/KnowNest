import "server-only";
import { after } from "next/server";
import { logger } from "./logger";

/**
 * Runs work after the response is sent (Vercel keeps the function alive via
 * waitUntil). Disabled in unit/integration tests, which call the work directly.
 */
export function background(name: string, task: () => Promise<unknown>): void {
  if (process.env.NODE_ENV === "test" || process.env.DISABLE_BACKGROUND === "1") return;
  const run = async () => {
    try {
      await task();
    } catch (err) {
      logger.error("background_task_failed", { name, error: err instanceof Error ? err.message : String(err) });
    }
  };
  try {
    after(run);
  } catch {
    void run();
  }
}
