/**
 * Phones, for Play's game screens. A phone gets its own layout, through the same query as the phone
 * rules in src/board/game.css, so the script and the styles always agree on what a phone is. A
 * desktop window never matches it.
 */
export const PHONE_QUERY = "(max-width: 760px), (max-height: 500px)";

/** A finger, not a mouse. */
export const touch = (): boolean => matchMedia("(pointer: coarse)").matches;

/** The words for this device: a finger taps where a mouse clicks. */
export function tapWords(text: string): string {
  return touch() ? text.replace(/\bClick\b/g, "Tap").replace(/\bclick\b/g, "tap") : text;
}
