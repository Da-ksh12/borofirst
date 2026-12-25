import { SALES_SCREENS } from "./sales.ts";
import { OPS_SCREENS } from "./ops.ts";
import { MORE_SCREENS } from "./more.ts";
import type { Screen } from "./types.ts";

/** Every screen built on the engine — one list drives the routes, the menu and the guard. */
export const SCREENS: Screen[] = [...SALES_SCREENS, ...OPS_SCREENS, ...MORE_SCREENS];
export const screenById = (id: string) => SCREENS.find((s) => s.id === id);
