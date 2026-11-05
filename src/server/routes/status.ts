/**
 * The status route, item 34: whether rooms are on. Only the join and admin screens call it, so solo
 * play makes no server call at all. Needs no credential and never writes. Server only.
 */
import { reply, type Deps } from "../http.js";

/** The body is not read, so any request, even an empty one, gets the answer. */
export async function status(_request: Request, deps: Deps): Promise<Response> {
  const row = (await deps.db.read("SELECT rooms_on FROM settings WHERE id = 1"))[0];
  return reply({ roomsOn: Number(row?.["rooms_on"] ?? 0) === 1 });
}
