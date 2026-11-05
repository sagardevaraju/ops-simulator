/**
 * The test tab, item 14: the live correctness checks, pass or fail shown plainly. The quick checks
 * run when the screen opens and the longer ones on request, both in a worker. The check logic and
 * fixtures live in src/checks, which Vitest also runs, so the tab and the tests cannot drift.
 *
 * Every trace and hand list is marked as not yet checked by Sagar, and the course check's first run
 * is shown as it ran, beside the current check.
 */
import { CHECKS, goldenHashes, report, type CheckReport, type CheckResult } from "../checks";
import { COURSE_FIRST_RUN } from "../checks/course";
import { runCheck, type CaseResult, type Check } from "../checks/types";
import type { FromChecksWorker, ToChecksWorker } from "../checks/worker";
import { failurePlate, h, loadingNote, tag } from "./dom";
import { elapsedWords } from "./present";
import type { Screen } from "./screen";

export type TestTabRow = {
  id: string;
  title: string;
  pass: boolean;
  evidence: string;
  /** Shown beside traces and hand lists: Sagar has not checked these himself. */
  awaitingSagar: boolean;
  cases: number;
  failing: CheckResult["cases"];
  note: string;
  seconds: number;
};

export type TestTabData = { groups: { group: string; rows: TestTabRow[] }[]; summary: CheckReport; golden: ReturnType<typeof goldenHashes> };

export function toTestTabData(summary: CheckReport): TestTabData {
  const groups: TestTabData["groups"] = [];
  for (const result of summary.results) {
    let group = groups.find((g) => g.group === result.group);
    if (!group) groups.push((group = { group: result.group, rows: [] }));
    group.rows.push({
      id: result.id,
      title: result.title,
      pass: result.pass,
      evidence: result.evidence,
      awaitingSagar: result.checkedBySagar === false,
      cases: result.cases.length,
      failing: result.cases.filter((c) => !c.pass),
      note: result.note,
      seconds: result.durationMs / 1000,
    });
  }
  return { groups, summary, golden: goldenHashes() };
}

/** Runs the chosen checks on the page, reporting each as it finishes. */
export async function runTestTab(tier: "fast" | "all", onResult?: (result: CheckResult) => void): Promise<TestTabData> {
  const results: CheckResult[] = [];
  for (const check of CHECKS) {
    if (tier === "fast" && check.tier !== "fast") continue;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const result = runCheck(check);
    results.push(result);
    onResult?.(result);
  }
  return toTestTabData(report(results));
}

// ---------- Running checks off the page ----------

export class ChecksCancelled extends Error {
  constructor() {
    super("checks cancelled");
    this.name = "ChecksCancelled";
  }
}

export class NoWorker extends Error {
  constructor() {
    super("the browser did not start a background worker");
    this.name = "NoWorker";
  }
}

/** Runs checks in a worker. Rejects with NoWorker when the worker never starts. */
function inWorker(ids: string[], onResult: (r: CheckResult) => void, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    let worker: Worker;
    try {
      worker = new Worker(new URL("../checks/worker.ts", import.meta.url), { type: "module" });
    } catch {
      reject(new NoWorker());
      return;
    }
    let started = false;
    const end = (action: () => void) => {
      clearTimeout(timer);
      signal.removeEventListener("abort", onAbort);
      worker.terminate();
      action();
    };
    const onAbort = () => end(() => reject(new ChecksCancelled()));
    const timer = setTimeout(() => !started && end(() => reject(new NoWorker())), 10_000);
    signal.addEventListener("abort", onAbort);
    worker.onerror = (event) => end(() => reject(started ? new Error(event.message || "the checks worker stopped") : new NoWorker()));
    worker.onmessage = ({ data }: MessageEvent<FromChecksWorker>) => {
      if (data.type === "ready") {
        started = true;
        clearTimeout(timer);
        worker.postMessage({ type: "run", ids } satisfies ToChecksWorker);
      } else if (data.type === "result") onResult(data.result);
      else if (data.type === "done") end(resolve);
      else if (data.type === "failed") end(() => reject(new Error(data.message)));
    };
  });
}

/** The quick checks may fall back to the page, since together they take about a second. */
async function onPage(ids: string[], onResult: (r: CheckResult) => void, signal: AbortSignal): Promise<void> {
  for (const id of ids) {
    if (signal.aborted) throw new ChecksCancelled();
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    onResult(runCheck(CHECKS.find((c) => c.id === id)!));
  }
}

// ---------- The screen ----------

type CheckState = { kind: "waiting" } | { kind: "running" } | { kind: "notRun" } | { kind: "done"; result: CheckResult };
type TierState = { kind: "idle" } | { kind: "running"; done: number; started: number } | { kind: "done"; ms: number; where: "worker" | "page" } | { kind: "cancelled" } | { kind: "failed"; detail: string; noWorker: boolean };

const SLOW_TIME = "about 4 minutes on a busy machine, most of it the course check";

/** Shows a long decimal from a check to 4 places, so no raw float reaches the page. The check itself compares the full value. */
const tidy = (text: string) => text.replace(/-?\d+\.\d{5,}/g, (m) => Number(m).toFixed(4));

function casesTable(check: Check, cases: readonly CaseResult[]): HTMLElement {
  const unchecked = check.checkedBySagar === false;
  return h(
    "div",
    { class: "table-scroll" },
    h(
      "table",
      { class: "results cases" },
      h("caption", { class: "visually-hidden" }, `${check.title}: every case, what was expected, what the engine gave, and whether it passed`),
      h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Case"), h("th", { scope: "col" }, "Expected"), h("th", { scope: "col" }, "Got"), h("th", { scope: "col" }, "Result"))),
      h(
        "tbody",
        {},
        cases.map((c) =>
          h(
            "tr",
            { class: c.pass ? null : "is-failing" },
            h("td", {}, h("span", { class: "case-name" }, c.name), unchecked && check.group === "Hand traces" && !c.name.startsWith("no trace") ? h("span", { class: "interval" }, tag("exploratory", "not yet checked by Sagar")) : null),
            h("td", { class: "mono-ish" }, tidy(c.expected)),
            h("td", { class: "mono-ish" }, tidy(c.actual)),
            h("td", {}, c.counted === false ? h("span", { class: "tag" }, "shown, not counted") : c.pass ? h("span", { class: "andon andon-run" }, "Pass") : h("span", { class: "andon andon-down" }, "Fail")),
          ),
        ),
      ),
    ),
  );
}

function statusOf(state: CheckState): HTMLElement {
  if (state.kind === "done") return state.result.pass ? h("span", { class: "andon andon-run status" }, "Passed") : h("span", { class: "andon andon-down status" }, "Failed");
  if (state.kind === "running") return h("span", { class: "andon andon-amber status" }, "Running");
  if (state.kind === "notRun") return h("span", { class: "chip chip-pending status" }, "Not run yet");
  return h("span", { class: "chip chip-pending status" }, "Waiting");
}

function checkPlate(check: Check, state: CheckState): HTMLElement {
  const body: (Node | null)[] = [];
  if (state.kind === "done") {
    const r = state.result;
    const failing = r.cases.filter((c) => !c.pass && c.counted !== false).length;
    const counted = r.cases.filter((c) => c.counted !== false).length;
    body.push(
      h("p", { class: "small" }, h("strong", {}, `${counted - failing} of ${counted} cases pass`), r.cases.length > counted ? `, and ${r.cases.length - counted} shown for comparison only` : "", `. Ran in ${elapsedWords(r.durationMs)}.`),
      h("details", { class: "chart-table", open: !r.pass }, h("summary", {}, r.pass ? `Show the ${r.cases.length} cases` : `Show the ${r.cases.length} cases, ${failing} failing`), casesTable(check, r.cases)),
    );
  } else if (state.kind === "notRun") {
    body.push(h("p", { class: "small muted not-run" }, "Not run yet. Use the button at the top to run the longer checks."));
  } else {
    body.push(h("div", { class: "stack-tight", "aria-hidden": "true" }, h("span", { class: "skeleton", style: "height: 1rem; width: 45%" }), h("span", { class: "skeleton", style: "height: 2rem" })));
  }
  return h(
    "article",
    { class: "plate stack-tight check", "data-check": check.id, "aria-labelledby": `check-${check.id}` },
    h("header", {}, h("h3", { id: `check-${check.id}` }, check.title), statusOf(state)),
    h(
      "div",
      { class: "row check-tags" },
      h("span", { class: "small muted" }, "Evidence:"),
      h("span", { class: "small" }, check.evidence),
      check.checkedBySagar === false ? tag("exploratory", "not yet checked by Sagar") : null,
      check.tier === "slow" ? tag("plain", "longer check") : null,
    ),
    h("p", { class: "small muted" }, check.note),
    ...body,
  );
}

function firstRunPlate(): HTMLElement {
  const run = COURSE_FIRST_RUN;
  const failed = run.cases.filter((c) => !c.pass);
  const fake: Check = { id: "course-first-run", group: "Course figures", title: "The course check's first run, as it ran", evidence: "course law", tier: "slow", note: "", checkedBySagar: null, run: () => [] };
  return h(
    "article",
    { class: "plate stack-tight check first-run", "data-check": "course-first-run", "aria-labelledby": "check-course-first-run" },
    h(
      "header",
      {},
      h("h3", { id: "check-course-first-run" }, "The course check's first run, kept as it ran"),
      failed.length ? h("span", { class: "andon andon-down status" }, `${failed.length} of ${run.cases.length} failed`) : h("span", { class: "andon andon-run status" }, "Passed"),
    ),
    h("div", { class: "row check-tags" }, h("span", { class: "small muted" }, "Recorded at commit"), h("span", { class: "small num" }, run.commit), tag("plain", "record, not rerun")),
    h("p", { class: "small" }, `${run.passed} of ${run.cases.length} cases passed. ${failed.map((c) => `${c.name} failed: ${c.actual} against ${c.expected}.`).join(" ")}`),
    h("p", { class: "small muted" }, run.note),
    h("details", { class: "chart-table" }, h("summary", {}, `Show the ${run.cases.length} cases as they ran`), casesTable(fake, run.cases)),
  );
}

export function testTabScreen(): Screen {
  const quick = CHECKS.filter((c) => c.tier === "fast");
  const slow = CHECKS.filter((c) => c.tier === "slow");
  const states = new Map<string, CheckState>(CHECKS.map((c) => [c.id, c.tier === "fast" ? { kind: "waiting" } : { kind: "notRun" }]));
  let quickTier: TierState = { kind: "running", done: 0, started: performance.now() };
  let slowTier: TierState = { kind: "idle" };
  let quickRun: AbortController | null = null;
  let slowRun: AbortController | null = null;

  const groupsHost = h("div", { class: "stack-loose" });
  const summaryHost = h("div", { class: "stack" });
  const slowButton = h("button", { class: "btn btn-primary", type: "button" }, `Run the ${slow.length} longer checks`);

  const plates = new Map<string, HTMLElement>();
  const groupNames = [...new Set(CHECKS.map((c) => c.group))];
  for (const group of groupNames) {
    const section = h("section", { class: "section", "aria-labelledby": `group-${group.replace(/\W+/g, "-")}` }, h("header", {}, h("h2", { id: `group-${group.replace(/\W+/g, "-")}` }, group)));
    const list = h("div", { class: "stack" });
    for (const check of CHECKS.filter((c) => c.group === group)) {
      const plate = checkPlate(check, states.get(check.id)!);
      plates.set(check.id, plate);
      list.append(plate);
      if (check.id === "course-simulation") list.append(firstRunPlate());
    }
    section.append(list);
    groupsHost.append(section);
  }

  const paintCheck = (check: Check) => {
    const next = checkPlate(check, states.get(check.id)!);
    plates.get(check.id)!.replaceWith(next);
    plates.set(check.id, next);
  };

  const tally = (list: readonly Check[]) => {
    let pass = 0;
    let fail = 0;
    for (const c of list) {
      const s = states.get(c.id)!;
      if (s.kind !== "done") continue;
      if (s.result.pass) pass++;
      else fail++;
    }
    return { pass, fail };
  };

  const tierLine = (label: string, list: readonly Check[], tier: TierState): HTMLElement => {
    const { pass, fail } = tally(list);
    const head = h("h3", {}, label);
    if (tier.kind === "running") {
      const note = loadingNote(`Running ${label.toLowerCase()}: ${tier.done} of ${list.length} done`);
      note.bar.max = list.length;
      note.bar.value = tier.done;
      return h("div", { class: "tier stack-tight" }, h("div", { class: "row row-between" }, head, h("span", { class: "muted small tier-elapsed" }, `${elapsedWords(performance.now() - tier.started)} so far`)), note.root);
    }
    if (tier.kind === "failed") {
      return h(
        "div",
        { class: "tier stack-tight" },
        head,
        failurePlate({
          heading: tier.noWorker ? "These checks could not start" : "The checks stopped before they finished",
          body: tier.noWorker
            ? "This browser did not start a background worker, and the longer checks would freeze the page for minutes, so they did not run. Results already shown are kept."
            : "Results already shown are kept. Try again. If it stops the same way, the detail below says what the browser reported.",
          retry: { label: "Try again", run: () => (list === slow ? startSlow() : startQuick()) },
          other: { label: "Open the experiments", href: "#/_experiments" },
          detail: tier.detail,
        }),
      );
    }
    if (tier.kind === "cancelled") {
      return h("div", { class: "tier stack-tight" }, head, h("p", { class: "small muted" }, "Cancelled. Checks that finished before you cancelled keep their results."));
    }
    if (tier.kind === "idle") {
      return h("div", { class: "tier stack-tight" }, head, h("p", { class: "small muted" }, `Not run yet. They take ${SLOW_TIME}, in the background.`));
    }
    const all = pass + fail === list.length;
    return h(
      "div",
      { class: "tier stack-tight" },
      h("div", { class: "row row-between" }, head, h("span", { class: "muted small" }, `Ran in ${elapsedWords(tier.ms)}${tier.where === "page" ? ", on the page" : ", in a background worker"}`)),
      fail
        ? h("p", { class: "andon andon-down tier-result" }, `${fail} of ${list.length} failed. ${pass} passed. The failing cases are open below.`)
        : h("p", { class: "andon andon-run tier-result" }, all ? `All ${list.length} passed` : `${pass} passed`),
    );
  };

  const paintSummary = () => {
    const hadFocus = document.activeElement === slowButton;
    const running = slowTier.kind === "running";
    // One button that changes its words, so focus never falls back to the page when a run starts or ends.
    slowButton.textContent = running ? "Cancel the longer checks" : slowTier.kind === "done" ? `Run the ${slow.length} longer checks again` : `Run the ${slow.length} longer checks`;
    slowButton.className = running ? "btn" : "btn btn-primary";
    summaryHost.replaceChildren(
      h(
        "div",
        { class: "grid-2 tiers" },
        tierLine("Quick checks", quick, quickTier),
        h(
          "div",
          { class: "stack-tight" },
          tierLine("Longer checks", slow, slowTier),
          h("div", { class: "btn-group" }, slowButton),
        ),
      ),
      // Every check at a glance, each a jump to its plate below.
      h(
        "ul",
        { class: "glance", "aria-label": "Every check at a glance" },
        CHECKS.map((check) =>
          h(
            "li",
            {},
            statusOf(states.get(check.id)!),
            h(
              "span",
              {},
              h("button", { class: "glance-link", type: "button", onclick: () => plates.get(check.id)?.scrollIntoView({ block: "start" }) }, check.title),
              check.checkedBySagar === false ? h("span", { class: "glance-mark" }, "not yet checked by Sagar") : null,
            ),
          ),
        ),
      ),
    );
    if (hadFocus) slowButton.focus();
  };

  const runTier = async (list: readonly Check[], allowPage: boolean, signal: AbortSignal, onTier: (t: TierState) => void) => {
    const started = performance.now();
    let done = 0;
    for (const c of list) states.set(c.id, { kind: "running" });
    list.forEach(paintCheck);
    onTier({ kind: "running", done, started });
    const onResult = (result: CheckResult) => {
      states.set(result.id, { kind: "done", result });
      paintCheck(CHECKS.find((c) => c.id === result.id)!);
      done++;
      onTier({ kind: "running", done, started });
    };
    const ids = list.map((c) => c.id);
    try {
      let where: "worker" | "page" = "worker";
      try {
        await inWorker(ids, onResult, signal);
      } catch (error) {
        if (!(error instanceof NoWorker) || !allowPage) throw error;
        where = "page";
        await onPage(ids.filter((id) => states.get(id)!.kind !== "done"), onResult, signal);
      }
      onTier({ kind: "done", ms: performance.now() - started, where });
    } catch (error) {
      for (const c of list) if (states.get(c.id)!.kind === "running") states.set(c.id, { kind: c.tier === "fast" ? "waiting" : "notRun" });
      list.forEach(paintCheck);
      if (error instanceof ChecksCancelled) onTier({ kind: "cancelled" });
      else onTier({ kind: "failed", detail: error instanceof Error ? `${error.name}: ${error.message}` : String(error), noWorker: error instanceof NoWorker });
    }
  };

  const startQuick = () => {
    quickRun = new AbortController();
    void runTier(quick, true, quickRun.signal, (t) => {
      quickTier = t;
      paintSummary();
    });
  };
  const startSlow = () => {
    slowRun = new AbortController();
    void runTier(slow, false, slowRun.signal, (t) => {
      slowTier = t;
      paintSummary();
    });
  };
  slowButton.addEventListener("click", () => (slowTier.kind === "running" ? slowRun?.abort() : startSlow()));

  const root = h(
    "div",
    { class: "stack-loose checks-screen" },
    h(
      "header",
      { class: "stack-tight page-head" },
      h("span", { class: "nameplate" }, "Correctness"),
      h("h1", { tabindex: "-1" }, "Correctness checks"),
      h(
        "p",
        { class: "lede" },
        "Every check here runs live in this browser on the same engine the experiments use. A passing test written by the same agent is not proof, so each check says what kind of evidence it is.",
      ),
    ),
    h(
      "div",
      { class: "notice notice-exploratory" },
      h("span", { class: "andon andon-amber", "aria-hidden": "true" }),
      h(
        "span",
        {},
        "Sagar has not yet checked the hand traces, the 300 round traces, the hash lists, the live gate cells or the cross check's chosen cells himself. Every one of them is marked ",
        h("strong", {}, "not yet checked by Sagar"),
        ", and none counts toward the deck's correctness list until he has.",
      ),
    ),
    h("section", { class: "plate stack", "aria-label": "Summary" }, summaryHost),
    groupsHost,
  );

  paintSummary();
  startQuick();
  const ticker = window.setInterval(() => {
    if (quickTier.kind === "running" || slowTier.kind === "running") {
      for (const el of root.querySelectorAll(".tier-elapsed")) {
        const tier = el.closest(".tiers")?.firstElementChild?.contains(el) ? quickTier : slowTier;
        if (tier.kind === "running") el.textContent = `${elapsedWords(performance.now() - tier.started)} so far`;
      }
    }
  }, 1000);

  return {
    title: "Correctness checks",
    nav: "checks",
    root,
    destroy() {
      quickRun?.abort();
      slowRun?.abort();
      window.clearInterval(ticker);
    },
  };
}
