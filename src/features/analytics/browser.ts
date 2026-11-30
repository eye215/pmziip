"use client";
import { indexedDbStore, type AnalyticsStore } from "../../lib/analytics/store";

let store: Promise<AnalyticsStore> | null = null;
/** One IndexedDB connection per page. */
export function analyticsStore() {
  store ??= indexedDbStore().catch((e) => {
    store = null;
    throw e;
  });
  return store;
}

const RETENTION = "pmzip:analytics-retention:v1";
export function readRetention(): number | null {
  try {
    const v = Number(window.localStorage.getItem(RETENTION));
    return v > 0 ? v : null;
  } catch {
    return null;
  }
}
export function writeRetention(days: number | null) {
  window.localStorage.setItem(RETENTION, days ? String(days) : "");
}
