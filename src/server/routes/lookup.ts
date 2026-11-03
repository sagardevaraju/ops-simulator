/** The lookup route: a code's kind and, for a scenario, its settings. Never an attempt seed. Server only. */
import type { LookupResult } from "../../transport/transport.js";
import { resolveCode } from "../codes.js";
import { readBody, Refusal, reply, type Deps } from "../http.js";
import { failedGuess } from "../limits.js";

/**
 * The kind lets the interface confirm before a class code starts a new group. The code is checked
 * before the failure limit, so a correct code always answers.
 */
export async function lookup(request: Request, deps: Deps): Promise<Response> {
  const { code } = await readBody(request);
  if (typeof code !== "string") throw new Refusal("invalid_request");
  const found = await resolveCode(deps.db, code, deps.now());
  if (!found || (found.kind !== "scenario" && found.phase === "ended")) return failedGuess(request, deps, "lookup");
  const result: LookupResult =
    found.kind === "scenario" ? { kind: "scenario", settings: JSON.parse(found.settings) } : { kind: found.kind };
  return reply(result);
}
