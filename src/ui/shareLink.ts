/**
 * Share and replay links, item 11. The whole scenario or action log travels in the link fragment,
 * so nothing reaches a server. JSON, then CompressionStream, then a 4 byte length, a 4 byte FNV 1a
 * checksum of the compressed bytes, and base64url. The length refuses anything after the compressed
 * stream, and the checksum refuses a link with an edited character.
 */
import { validateScenario, type ValidateOptions } from "../core/validator";
import type { Action, Scenario } from "../core/types";

const SCENARIO_PREFIX = "s=";
const REPLAY_PREFIX = "r=";
/** Decompressed size limit, so a crafted link cannot fill memory. Inferred. */
const MAX_JSON_BYTES = 2_000_000;

export type LinkResult<T> = { ok: true; value: T } | { ok: false; errors: string[] };

/** Browser support, checked once at setup. */
export function shareLinksSupported(): boolean {
  return typeof CompressionStream === "function" && typeof DecompressionStream === "function";
}

function toBase64Url(bytes: Uint8Array): string {
  let text = "";
  for (const byte of bytes) text += String.fromCharCode(byte);
  return btoa(text).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

function fromBase64Url(text: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[A-Za-z0-9_-]*$/.test(text)) return null;
  try {
    const binary = atob(text.replaceAll("-", "+").replaceAll("_", "/"));
    return Uint8Array.from(binary, (char) => char.charCodeAt(0));
  } catch {
    return null;
  }
}

async function readAll(stream: ReadableStream<Uint8Array>, limit: number): Promise<Uint8Array | null> {
  const reader = stream.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.length;
    if (total > limit) {
      await reader.cancel();
      return null;
    }
    parts.push(value);
  }
  const out = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

/** 32 bit FNV 1a over bytes. Not a security measure, only a guard against an edited or damaged link. */
function fnv1a(bytes: Uint8Array): number {
  let hash = 0x811c9dc5;
  for (const byte of bytes) hash = Math.imul(hash ^ byte, 0x01000193) >>> 0;
  return hash;
}

const HEADER = 8;

async function pack(value: unknown): Promise<string> {
  const input = new TextEncoder().encode(JSON.stringify(value));
  const stream = new Blob([input]).stream().pipeThrough(new CompressionStream("deflate-raw"));
  const body = (await readAll(stream, Number.MAX_SAFE_INTEGER))!;
  const out = new Uint8Array(HEADER + body.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, body.length);
  view.setUint32(4, fnv1a(body));
  out.set(body, HEADER);
  return toBase64Url(out);
}

async function unpack(text: string): Promise<LinkResult<unknown>> {
  const bytes = fromBase64Url(text);
  if (!bytes || bytes.length <= HEADER) return { ok: false, errors: ["the link is not readable"] };
  const view = new DataView(bytes.buffer, bytes.byteOffset);
  const body = bytes.subarray(HEADER);
  if (view.getUint32(0) !== body.length) return { ok: false, errors: ["the link is not readable"] };
  if (view.getUint32(4) !== fnv1a(body)) return { ok: false, errors: ["the link was changed or damaged"] };
  try {
    const stream = new Blob([body]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
    const json = await readAll(stream, MAX_JSON_BYTES);
    if (!json) return { ok: false, errors: ["the link holds too much data"] };
    return { ok: true, value: JSON.parse(new TextDecoder().decode(json)) };
  } catch {
    return { ok: false, errors: ["the link is not readable"] };
  }
}

function payload(fragment: string, prefix: string): string | null {
  const text = fragment.startsWith("#") ? fragment.slice(1) : fragment;
  return text.startsWith(prefix) ? text.slice(prefix.length) : null;
}

/** The fragment for a scenario, with its leading #. */
export async function encodeScenario(scenario: Scenario): Promise<string> {
  return `#${SCENARIO_PREFIX}${await pack(scenario)}`;
}

/** A link is outside input, so it always goes through the validator. */
export async function decodeScenario(fragment: string, options: ValidateOptions = {}): Promise<LinkResult<Scenario>> {
  const text = payload(fragment, SCENARIO_PREFIX);
  if (text === null) return { ok: false, errors: ["the link holds no scenario"] };
  const unpacked = await unpack(text);
  if (!unpacked.ok) return unpacked;
  const checked = validateScenario(unpacked.value, options);
  return checked.ok ? { ok: true, value: unpacked.value as Scenario } : { ok: false, errors: checked.errors };
}

export type ReplayLink = { scenario: Scenario; log: Action[] };

export async function encodeReplay(replay: ReplayLink): Promise<string> {
  return `#${REPLAY_PREFIX}${await pack(replay)}`;
}

/** Checks the scenario and that the log is a list. Replay itself refuses a bad entry, with replay_failed. */
export async function decodeReplay(fragment: string, options: ValidateOptions = {}): Promise<LinkResult<ReplayLink>> {
  const text = payload(fragment, REPLAY_PREFIX);
  if (text === null) return { ok: false, errors: ["the link holds no replay"] };
  const unpacked = await unpack(text);
  if (!unpacked.ok) return unpacked;
  const value = unpacked.value as Partial<ReplayLink> | null;
  if (typeof value !== "object" || value === null || !Array.isArray(value.log)) return { ok: false, errors: ["the replay has no action log"] };
  const checked = validateScenario(value.scenario, options);
  return checked.ok ? { ok: true, value: { scenario: value.scenario as Scenario, log: value.log as Action[] } } : { ok: false, errors: checked.errors };
}
