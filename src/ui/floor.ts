/** The showcase's floor drawing, a picture of a line, shared by the start screen and the game. */
import floorSvg from "./floor.svg?raw";

/** Decorative wherever it is used, since the words beside it say what it shows. */
export function floorArt(): HTMLElement {
  const box = document.createElement("div");
  box.className = "floor-art";
  // The drawing is a file from this repository, never text from a run or a user.
  box.innerHTML = floorSvg;
  const drawing = box.querySelector("svg");
  drawing?.setAttribute("aria-hidden", "true");
  drawing?.setAttribute("focusable", "false");
  drawing?.removeAttribute("role");
  drawing?.removeAttribute("aria-labelledby");
  return box;
}
