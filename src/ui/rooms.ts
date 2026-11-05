/**
 * What the join and admin screens share: one transport each, the room this browser is in, and the
 * footer line for group play. Only these two screens touch the server, so solo play never calls it.
 */
import { CURRENT_VERSIONS } from "../core/scenario";
import { memoryTokenStore, PollingTransport } from "../transport/polling";
import { ERROR_MESSAGES, type ErrorCode } from "../transport/transport";

/** The footer on the group screens, in place of the solo one, since these do send things. */
export const ROOM_FOOTNOTE = "In group play your name, your group's calls and your chat go to the class server, which clears them overnight.";

let player: PollingTransport | null = null;
let admin: PollingTransport | null = null;

/** The player's transport. Its seat token lives in local storage, so a reload keeps the seat. */
export function playerTransport(): PollingTransport {
  player ??= new PollingTransport({ versions: CURRENT_VERSIONS });
  return player;
}

/** The admin's transport holds no player token, so the admin cookie is its only credential. */
export function adminTransport(): PollingTransport {
  admin ??= new PollingTransport({ versions: CURRENT_VERSIONS, tokens: memoryTokenStore() });
  return admin;
}

/** The group this browser sits in, by its group code, so a reload returns to the same seat. */
export type SavedRoom = { code: string; nickname: string };
const ROOM_KEY = "ops.room";

export function savedRoom(): SavedRoom | null {
  try {
    const raw = localStorage.getItem(ROOM_KEY);
    const parsed = raw ? (JSON.parse(raw) as Partial<SavedRoom>) : null;
    return parsed && typeof parsed.code === "string" && typeof parsed.nickname === "string" ? { code: parsed.code, nickname: parsed.nickname } : null;
  } catch {
    return null;
  }
}

export function saveRoom(room: SavedRoom | null): void {
  try {
    if (room) localStorage.setItem(ROOM_KEY, JSON.stringify(room));
    else localStorage.removeItem(ROOM_KEY);
  } catch {
    // Without storage a reload asks to join again, which is all that is lost.
  }
}

/** One message per code, with the rooms switch said the way the join screen says it. */
export function roomError(code: ErrorCode): string {
  if (code === "rooms_off") return "Group play is off right now. You can still play on your own.";
  if (code === "server_unreachable") return "The class server can't be reached right now. You can still play on your own.";
  return ERROR_MESSAGES[code];
}
