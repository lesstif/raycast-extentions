// Process logic stays independent of Raycast so it can be tested with Node.

/** Speech daemons behind macOS Dictation. launchd starts them again on demand. */
export const DICTATION_PROCESSES = ["corespeechd", "assistantd"] as const;

export type KillStatus = "killed" | "not-running" | "failed";

export interface KillResult {
  name: string;
  status: KillStatus;
  error?: string;
}

/** Runs `killall <name>`. Rejects with `code` 1 when no process has that name. */
export type Killall = (name: string) => Promise<unknown>;

export async function killProcesses(names: readonly string[], killall: Killall): Promise<KillResult[]> {
  return Promise.all(
    names.map(async (name): Promise<KillResult> => {
      try {
        await killall(name);
        return { name, status: "killed" };
      } catch (error) {
        const { code, stderr, message } = error as { code?: unknown; stderr?: string; message?: string };
        // killall exits with 1 and "No matching processes" when nothing is running.
        if (code === 1 && /no matching processes/i.test(stderr ?? "")) return { name, status: "not-running" };
        return { name, status: "failed", error: (stderr || message || String(error)).trim() };
      }
    }),
  );
}

export function hasFailure(results: readonly KillResult[]): boolean {
  return results.some(({ status }) => status === "failed");
}

/** One line for the Raycast HUD. */
export function summarize(results: readonly KillResult[]): string {
  const names = (status: KillStatus) => results.filter((r) => r.status === status).map((r) => r.name);
  const failed = names("failed");
  const killed = names("killed");
  if (failed.length) {
    const reason = results.find((r) => r.status === "failed")?.error;
    return `Could not kill ${failed.join(", ")}${reason ? `: ${reason}` : ""}`;
  }
  if (!killed.length) return "Dictation processes were not running";
  const skipped = names("not-running");
  return `Killed ${killed.join(", ")}${skipped.length ? ` (${skipped.join(", ")} was not running)` : ""}`;
}
