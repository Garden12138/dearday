import type { DearDayAPI } from "@shared/types";

declare global {
  interface Window {
    dearday: DearDayAPI;
  }
}

export {};
