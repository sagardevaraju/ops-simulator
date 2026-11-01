/** The method list. The module is passed to the engine, so core imports no method. */
import type { Module } from "../core/types";
import { conwip } from "./conwip";
import { push } from "./push";

export const METHODS: readonly Module[] = [push, conwip];

export function getMethod(id: string): Module | undefined {
  return METHODS.find((module) => module.id === id);
}

export { conwip, push };
