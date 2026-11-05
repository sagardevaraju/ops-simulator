/**
 * A small element builder. Text always goes in as text nodes, never as markup, so no string from a
 * result or an error message can become HTML.
 */
import { EVIDENCE_WORDS, type Evidence } from "./present";

type Child = Node | string | number | null | undefined | false;
type Attrs = Record<string, string | number | boolean | null | undefined | ((event: Event) => void)>;

export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Child | Child[])[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [key, value] of Object.entries(attrs)) {
    if (value === null || value === undefined || value === false) continue;
    if (typeof value === "function") el.addEventListener(key.replace(/^on/, ""), value as EventListener);
    else if (value === true) el.setAttribute(key, "");
    else el.setAttribute(key, String(value));
  }
  append(el, children);
  return el;
}

export function append(el: Element, children: (Child | Child[])[]): void {
  for (const child of children.flat()) {
    if (child === null || child === undefined || child === false) continue;
    el.append(child instanceof Node ? child : String(child));
  }
}

const SVG = "http://www.w3.org/2000/svg";

export function svg(tag: string, attrs: Record<string, string | number> = {}, ...children: SVGElement[]): SVGElement {
  const el = document.createElementNS(SVG, tag);
  for (const [key, value] of Object.entries(attrs)) el.setAttribute(key, String(value));
  for (const child of children) el.append(child);
  return el;
}

/** The loading gear from the showcase, decorative. */
export function gear(): SVGElement {
  return svg(
    "svg",
    { class: "gear", viewBox: "0 0 24 24", "aria-hidden": "true" },
    svg("path", {
      fill: "currentColor",
      d: "M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zm9.4 5.4-1.6-.5a7.5 7.5 0 0 0 0-1.8l1.6-.5a1 1 0 0 0 .6-1.3l-1-2.4a1 1 0 0 0-1.3-.5l-1.5.7a7.6 7.6 0 0 0-1.3-1.3l.7-1.5a1 1 0 0 0-.5-1.3l-2.4-1a1 1 0 0 0-1.3.6l-.5 1.6a7.5 7.5 0 0 0-1.8 0l-.5-1.6a1 1 0 0 0-1.3-.6l-2.4 1a1 1 0 0 0-.5 1.3l.7 1.5a7.6 7.6 0 0 0-1.3 1.3l-1.5-.7a1 1 0 0 0-1.3.5l-1 2.4a1 1 0 0 0 .6 1.3l1.6.5a7.5 7.5 0 0 0 0 1.8l-1.6.5a1 1 0 0 0-.6 1.3l1 2.4a1 1 0 0 0 1.3.5l1.5-.7a7.6 7.6 0 0 0 1.3 1.3l-.7 1.5a1 1 0 0 0 .5 1.3l2.4 1a1 1 0 0 0 1.3-.6l.5-1.6a7.5 7.5 0 0 0 1.8 0l.5 1.6a1 1 0 0 0 1.3.6l2.4-1a1 1 0 0 0 .5-1.3l-.7-1.5a7.6 7.6 0 0 0 1.3-1.3l1.5.7a1 1 0 0 0 1.3-.5l1-2.4a1 1 0 0 0-.6-1.3z",
    }),
  );
}

/** An evidence tag. */
export function tag(kind: "measured" | "arithmetic" | "exploratory" | "sample" | "down" | "plain", text: string): HTMLSpanElement {
  return h("span", { class: kind === "plain" ? "tag" : `tag tag-${kind}` }, text);
}

/** A loading note with the gear, a progress element and a sentence that says what is running. */
export function loadingNote(text: string): { root: HTMLElement; text: HTMLSpanElement; bar: HTMLProgressElement } {
  const words = h("span", {}, text);
  const bar = h("progress", { max: 1, "aria-label": text });
  const root = h("div", { class: "stack-tight" }, h("div", { class: "loading-note", role: "status" }, gear(), words), bar);
  return { root, text: words, bar };
}

/** A failure plate: what happened, what is kept, a retry, a way on, and the detail behind a disclosure. */
export function failurePlate(opts: { heading: string; body: string; retry: { label: string; run: () => void }; other?: { label: string; href: string }; detail: string }): HTMLElement {
  return h(
    "div",
    { class: "failure", role: "alert" },
    h("h3", { tabindex: "-1" }, h("span", { class: "andon andon-down", "aria-hidden": "true" }), opts.heading),
    h("p", {}, opts.body),
    h(
      "div",
      { class: "btn-group" },
      h("button", { class: "btn btn-primary", type: "button", onclick: opts.retry.run }, opts.retry.label),
      opts.other ? h("a", { class: "btn", href: opts.other.href }, opts.other.label) : null,
    ),
    h("details", {}, h("summary", {}, "What the browser reported"), h("pre", {}, opts.detail)),
  );
}

const TAG_CLASS: Record<Evidence, "measured" | "arithmetic" | "exploratory" | "down"> = {
  measured: "measured",
  arithmetic: "arithmetic",
  exploratory: "exploratory",
  failed: "down",
  replicated: "measured",
};

/** The tag for a kind of evidence, in the words the design system sets. */
export const evidenceTag = (evidence: Evidence) => tag(TAG_CLASS[evidence], EVIDENCE_WORDS[evidence]);
