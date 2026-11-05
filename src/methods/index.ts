/** The method list. The module is passed to the engine, so core imports no method. */
import type { Module } from "../core/types";
import { conwip } from "./conwip";
import { kanban1 } from "./kanban1";
import { kanban2 } from "./kanban2";
import { mrp } from "./mrp";
import { push } from "./push";

export const METHODS: readonly Module[] = [push, conwip, kanban1, kanban2, mrp];

export function getMethod(id: string): Module | undefined {
  return METHODS.find((module) => module.id === id);
}

export { conwip, kanban1, kanban2, mrp, push };
