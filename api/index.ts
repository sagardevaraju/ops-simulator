/**
 * The one dispatcher for every route, so the site stays within Hobby's function limit. Each later
 * route adds a file in src/server/routes and one line in `routes`. The export shape and whether
 * the rewrite in vercel.json reaches this file are unverified until the hosting spike.
 */
import { failureResponse, liveDeps, Refusal, refusalResponse, type Deps } from "../src/server/http.js";
import { createSession } from "../src/server/routes/session.js";
import { lookup } from "../src/server/routes/lookup.js";
import { join } from "../src/server/routes/join.js";
import { sendAction } from "../src/server/routes/action.js";
import { poll } from "../src/server/routes/poll.js";
import { leave } from "../src/server/routes/leave.js";
import { adminManage, adminSummary } from "../src/server/routes/admin.js";
import { adminLogin } from "../src/server/routes/adminLogin.js";
import { chat } from "../src/server/routes/chat.js";
import { commit } from "../src/server/routes/commit.js";
import { reveal } from "../src/server/routes/reveal.js";
import { settings } from "../src/server/routes/settings.js";
import { status } from "../src/server/routes/status.js";

type Handler = (request: Request, deps: Deps) => Promise<Response>;

const routes: Record<string, { method: "GET" | "POST"; handler: Handler }> = {
  session: { method: "POST", handler: createSession },
  lookup: { method: "POST", handler: lookup },
  join: { method: "POST", handler: join },
  action: { method: "POST", handler: sendAction },
  poll: { method: "GET", handler: poll },
  leave: { method: "POST", handler: leave },
  "admin/manage": { method: "POST", handler: adminManage },
  "admin/summary": { method: "POST", handler: adminSummary },
  "admin/login": { method: "POST", handler: adminLogin },
  commit: { method: "POST", handler: commit },
  reveal: { method: "POST", handler: reveal },
  chat: { method: "POST", handler: chat },
  status: { method: "POST", handler: status },
  settings: { method: "POST", handler: settings },
};

function routeName(url: URL): string {
  return url.searchParams.get("route") ?? url.pathname.replace(/^\/api\//, "");
}

/** Every refusal becomes its status and code. Anything else is logged by name only, so no secret reaches a log. */
export async function dispatch(request: Request, deps: Deps): Promise<Response> {
  try {
    const route = Object.hasOwn(routes, routeName(new URL(request.url))) ? routes[routeName(new URL(request.url))] : undefined;
    if (!route || route.method !== request.method) throw new Refusal("not_found");
    return await route.handler(request, deps);
  } catch (error) {
    if (error instanceof Refusal) return refusalResponse(error);
    console.error("Route failed:", error instanceof Error ? error.name : "unknown");
    return failureResponse();
  }
}

export default {
  fetch(request: Request): Promise<Response> {
    return dispatch(request, liveDeps());
  },
};
