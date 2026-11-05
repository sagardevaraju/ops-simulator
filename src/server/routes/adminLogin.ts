/**
 * The admin/login route, item 26. The admin token arrives in the link's fragment, which a browser
 * never sends, and this route swaps it for a cookie the page's scripts cannot read. The cookie lives
 * only as long as its session and goes only to the API. Server only.
 */
import { ADMIN_COOKIE, findAdmin } from "../auth.js";
import { effectiveExpiry, isExpired } from "../db.js";
import { readBody, Refusal, reply, type Deps } from "../http.js";

/** The shape newToken makes: 32 bytes in base64url. Anything else is refused before the database is asked. */
const ADMIN_TOKEN = /^[A-Za-z0-9_-]{22,128}$/;

export async function adminLogin(request: Request, deps: Deps): Promise<Response> {
  const { token } = await readBody(request);
  if (typeof token !== "string" || !ADMIN_TOKEN.test(token)) throw new Refusal("invalid_request");
  const admin = await findAdmin(deps.db, token, "");
  if (!admin) throw new Refusal("invalid_admin_token");
  const now = deps.now();
  if (isExpired(admin, now)) throw new Refusal("token_expired");
  const seconds = Math.max(1, Math.floor((effectiveExpiry(admin) - now) / 1000));
  // Secure is honored on http://localhost too, so local tests see the same cookie as the site.
  const cookie = `${ADMIN_COOKIE}=${token}; Path=/api; Max-Age=${String(seconds)}; HttpOnly; Secure; SameSite=Strict`;
  return reply({}, { "set-cookie": cookie });
}
