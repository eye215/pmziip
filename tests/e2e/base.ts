import { test as base } from "@playwright/test";

export * from "@playwright/test";

/**
 * The synthetic demo records are dated November 2026, and the app opens on
 * "this month". Pin every browser context's clock there so the suite does
 * not depend on the day it runs. Timers keep running.
 */
export const E2E_NOW = new Date("2026-11-20T03:00:00Z");
export const test = base.extend({
  context: async ({ context }, provide) => {
    await context.clock.setFixedTime(E2E_NOW);
    await provide(context);
  },
});
