import { threadKey } from "./classify";

export type ThreadSource = {
  id: string;
  title: string;
  reference: string;
  collectedAt: string;
};
export type WorkThread = {
  key: string;
  title: string;
  sourceIds: string[];
  first: string;
  last: string;
};

/**
 * One work item per request: sources sharing the normalized subject or the
 * same link (e.g. one Gmail thread) are joined (union-find); a manual
 * override puts a source into another item. Sorted by first date.
 */
export function buildThreads(
  sources: ThreadSource[],
  overrides: Record<string, string> = {},
): WorkThread[] {
  const parent = new Map<string, string>();
  const find = (x: string): string => {
    let r = x;
    while (parent.get(r) !== r) r = parent.get(r)!;
    let y = x;
    while (parent.get(y) !== r) {
      const n = parent.get(y)!;
      parent.set(y, r);
      y = n;
    }
    return r;
  };
  const union = (a: string, b: string) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra < rb ? rb : ra, ra < rb ? ra : rb);
  };
  const add = (x: string) => {
    if (!parent.has(x)) parent.set(x, x);
  };
  for (const s of sources) {
    add(`s:${s.id}`);
    const k = overrides[s.id] ?? threadKey(s.title);
    if (k) {
      add(`k:${k}`);
      union(`s:${s.id}`, `k:${k}`);
    }
    if (s.reference && !overrides[s.id]) {
      add(`r:${s.reference}`);
      union(`s:${s.id}`, `r:${s.reference}`);
    }
  }
  const groups = new Map<string, ThreadSource[]>();
  for (const s of sources) {
    const r = find(`s:${s.id}`);
    const g = groups.get(r) ?? [];
    g.push(s);
    groups.set(r, g);
  }
  return [...groups.values()]
    .map((g) => {
      g.sort((a, b) => (a.collectedAt < b.collectedAt ? -1 : 1));
      const key =
        overrides[g[0].id] ?? (threadKey(g[0].title) || `id:${g[0].id}`);
      return {
        key,
        title: g[0].title,
        sourceIds: g.map((s) => s.id),
        first: g[0].collectedAt,
        last: g.at(-1)!.collectedAt,
      };
    })
    .sort((a, b) => (a.first < b.first ? -1 : 1));
}
