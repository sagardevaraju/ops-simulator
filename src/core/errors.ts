import type { EngineErrorCode } from "./types";

/** An engine error, thrown and never sent to the server. See docs/data_model.md. */
export class EngineError extends Error {
  readonly code: EngineErrorCode;
  constructor(code: EngineErrorCode, detail?: string, options?: { cause?: unknown }) {
    super(detail ? `${code}: ${detail}` : code, options);
    this.name = "EngineError";
    this.code = code;
  }
}
