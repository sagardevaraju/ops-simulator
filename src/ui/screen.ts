/** What every screen gives the shell. */
export type Screen = {
  /** The document title, before the site name. */
  title: string;
  /** Which navigation item is current, or null for none. */
  nav: "home" | "play" | "decide" | "simulate" | "experiments" | "checks" | null;
  root: HTMLElement;
  /** The footer line, when the screen needs one other than the solo screens' own. */
  footnote?: string;
  /** Stops anything still running, such as a worker, when the user leaves the screen. */
  destroy?(): void;
};
