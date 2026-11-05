/**
 * The settings route, item 34. It flips the rooms switch with the instructor code, so turning rooms
 * off needs no redeploy. Joins, actions, commits and chat stop at once, and polls still answer, so
 * a class already playing can still see its reveal. Server only.
 */
import { requireInstructor } from "../auth.js";
import { readBody, Refusal, reply, type Deps } from "../http.js";

export async function settings(request: Request, deps: Deps): Promise<Response> {
  requireInstructor(request, deps);
  const { roomsOn } = await readBody(request);
  if (typeof roomsOn !== "boolean") throw new Refusal("invalid_request");
  await deps.db.write("UPDATE settings SET rooms_on = ? WHERE id = 1", [roomsOn ? 1 : 0]);
  return reply({});
}
