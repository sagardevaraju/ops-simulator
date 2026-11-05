/**
 * Runs visible checks off the page, so a check that takes a minute never freezes the screen. It
 * holds nothing between runs and posts each plain result as it finishes.
 */
import { CHECKS } from "./index";
import { runCheck, type CheckResult } from "./types";

export type ToChecksWorker = { type: "run"; ids: string[] };
export type FromChecksWorker = { type: "ready" } | { type: "result"; result: CheckResult } | { type: "done" } | { type: "failed"; message: string };

type Scope = { postMessage(message: FromChecksWorker): void; onmessage: ((event: { data: ToChecksWorker }) => void) | null };

export function attachChecksWorker(scope: Scope): void {
  scope.onmessage = ({ data }) => {
    if (data.type !== "run") return;
    try {
      for (const id of data.ids) {
        const check = CHECKS.find((c) => c.id === id);
        if (!check) throw new Error(`no check ${id}`);
        scope.postMessage({ type: "result", result: runCheck(check) });
      }
      scope.postMessage({ type: "done" });
    } catch (error) {
      scope.postMessage({ type: "failed", message: error instanceof Error ? error.message : String(error) });
    }
  };
  scope.postMessage({ type: "ready" });
}

declare const WorkerGlobalScope: { new (): unknown } | undefined;

if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  attachChecksWorker(self as unknown as Scope);
}
