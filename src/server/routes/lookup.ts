/** The lookup route: a code's kind and, for a scenario, its settings. Never an attempt seed. Server only. */
import type { LookupResult } from "../../transport/transport";
import { resolveCode } from "../codes";
import { readBody, Refusal, reply, type Deps } from "../http";
import { checkRateLimit, recordFailure } from "../limits";

export async function lookup(request: Request, deps: Deps): Promise<Response> {
  await checkRateLimit(request, deps, "lookup");
  const { code } = await readBody(request);
  if (typeof code !== "string") throw new Refusal("invalid_request");
  const found = await resolveCode(deps.db, code, deps.now());
  if (!found || (found.kind !== "scenario" && found.phase === "ended")) {
    await recordFailure(request, deps, "lookup");
    throw new Refusal("code_not_active");
  }
  const result: LookupResult =
    found.kind === "scenario" ? { kind: "scenario", settings: JSON.parse(found.settings) } : { kind: found.kind };
  return reply(result);
}
