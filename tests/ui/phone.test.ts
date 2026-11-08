/**
 * Play's words on a phone: a finger taps where a mouse clicks, and nothing else in a line changes.
 * The browser's pointer query is stubbed, since the unit tests run without a page.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { tapWords } from "../../src/ui/phone";

function pointer(coarse: boolean): void {
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: coarse && query === "(pointer: coarse)" }));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("tapWords", () => {
  it("says tap on a touch screen, in either case, and keeps the rest of the line", () => {
    pointer(true);
    expect(tapWords("Click the packer to finish its job.")).toBe("Tap the packer to finish its job.");
    expect(tapWords("No free card. Click again to push one in without a card.")).toBe("No free card. Tap again to push one in without a card.");
    expect(tapWords("Raw stock, click to bring in")).toBe("Raw stock, tap to bring in");
  });

  it("leaves a mouse's words alone", () => {
    pointer(false);
    expect(tapWords("Click the packer to finish its job.")).toBe("Click the packer to finish its job.");
  });

  it("never changes a word that only starts with click", () => {
    pointer(true);
    expect(tapWords("Clicks and clicking stay as they are.")).toBe("Clicks and clicking stay as they are.");
  });
});
