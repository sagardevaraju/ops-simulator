/** The web worker for batch runs, item 13. It holds nothing between runs. */
import { createBatch, type FromWorker, type ToWorker } from "./runner";

export type WorkerScope = {
  postMessage(message: FromWorker): void;
  onmessage: ((event: { data: ToWorker }) => void) | null;
};

/** How often progress is posted. */
const PROGRESS_MS = 100;

export function attachWorker(scope: WorkerScope): void {
  scope.onmessage = ({ data }) => {
    if (data.type !== "run") return;
    try {
      const batch = createBatch(data.request);
      while (!batch.step(PROGRESS_MS, () => performance.now())) scope.postMessage({ type: "progress", progress: batch.progress() });
      scope.postMessage({ type: "progress", progress: batch.progress() });
      scope.postMessage({ type: "done", results: batch.results() });
    } catch (error) {
      scope.postMessage({ type: "failed", message: error instanceof Error ? error.message : String(error) });
    }
  };
  scope.postMessage({ type: "ready" });
}

declare const WorkerGlobalScope: { new (): unknown } | undefined;

if (typeof WorkerGlobalScope !== "undefined" && self instanceof WorkerGlobalScope) {
  attachWorker(self as unknown as WorkerScope);
}
