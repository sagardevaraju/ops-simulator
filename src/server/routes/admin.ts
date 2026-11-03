/**
 * The admin/manage route, server side only for now. It holds the controls that recover a class
 * from trouble: remove a group, stop all new joins, and issue a fresh class code that cancels the
 * old one, plus End session. The other commands come with the admin screens. Server only.
 */
import type { AdminManaged } from "../../transport/transport.js";
import { requireAdmin } from "../auth.js";
import { isUniqueViolation } from "../db.js";
import { readBody, Refusal, reply, type Deps } from "../http.js";
import { endSession } from "./session.js";

const answer = (classCode: string | null = null) => reply({ classCode } satisfies AdminManaged);

export async function adminManage(request: Request, deps: Deps): Promise<Response> {
  const admin = await requireAdmin(request, deps);
  const body = await readBody(request);
  const sessionId = admin.session_id;
  const now = deps.now();
  if (body["kind"] === "endSession") {
    await endSession(deps.db, sessionId, now);
    return answer();
  }
  if (admin.phase === "ended") throw new Refusal("session_ended");

  switch (body["kind"]) {
    case "removeGroup": {
      // Everyone in it leaves at once and it locks, so it stops counting toward the 30 and nobody rejoins by its code.
      const groupId = body["groupId"];
      if (typeof groupId !== "string") throw new Refusal("invalid_request");
      const found = await deps.db.read("SELECT 1 FROM groups WHERE id = ? AND session_id = ?", [groupId, sessionId]);
      if (found.length === 0) throw new Refusal("wrong_group");
      await deps.db.writeAll([
        { sql: "UPDATE members SET left_at = ?, stations = '[]' WHERE group_id = ? AND left_at IS NULL", args: [now, groupId] },
        { sql: "UPDATE groups SET locked = 1, version = version + 1 WHERE id = ?", args: [groupId] },
        { sql: "UPDATE sessions SET version = version + 1 WHERE id = ?", args: [sessionId] },
      ]);
      return answer();
    }
    case "lockJoins": {
      // Players already in keep playing, and a reload of a held seat still gets through.
      if (typeof body["locked"] !== "boolean") throw new Refusal("invalid_request");
      await deps.db.write("UPDATE sessions SET joins_locked = ?, version = version + 1 WHERE id = ?", [body["locked"] ? 1 : 0, sessionId]);
      return answer();
    }
    case "newClassCode": {
      // The old code stops working at once. Group codes and seats are untouched.
      for (let tries = 0; ; tries++) {
        const code = deps.newCode();
        try {
          await deps.db.writeAll([
            { sql: "DELETE FROM codes WHERE kind = 'class' AND target_id = ?", args: [sessionId] },
            { sql: "INSERT INTO codes (code, kind, target_id, expires_at) VALUES (?, 'class', ?, NULL)", args: [code, sessionId] },
            { sql: "UPDATE sessions SET class_code = ?, version = version + 1 WHERE id = ?", args: [code, sessionId] },
          ]);
          return answer(code);
        } catch (error) {
          if (!isUniqueViolation(error) || tries >= 4) throw error;
        }
      }
    }
    default:
      throw new Refusal("invalid_request");
  }
}
