"use client";
import { z } from "zod";
import { session } from "../records/browser-store";
import {
  templateSchema,
  type MappingTemplate,
} from "../../lib/analytics/mapping";

/** Mapping templates (all versions; a version is never edited in place). */
export const templatesKey = () =>
  `pmzip:mapping-templates:v1:${session.ownerId}:${session.workspaceId}`;
const listSchema = z.array(templateSchema).max(500);

export function loadTemplates(): MappingTemplate[] {
  try {
    const raw = window.localStorage.getItem(templatesKey());
    return raw ? listSchema.parse(JSON.parse(raw)) : [];
  } catch {
    return [];
  }
}
/** Latest version per lineage. */
export function latestTemplates(all: MappingTemplate[]) {
  const by = new Map<string, MappingTemplate>();
  for (const t of all) {
    const cur = by.get(t.lineage);
    if (!cur || t.version > cur.version) by.set(t.lineage, t);
  }
  return [...by.values()].sort((a, b) => a.name.localeCompare(b.name));
}
/** Saves a new version (or a first version) and returns it. */
export function saveTemplateVersion(
  draft: Omit<MappingTemplate, "id" | "version" | "createdAt">,
): MappingTemplate {
  const all = loadTemplates();
  const version =
    Math.max(
      0,
      ...all.filter((t) => t.lineage === draft.lineage).map((t) => t.version),
    ) + 1;
  const t = templateSchema.parse({
    ...draft,
    id: crypto.randomUUID(),
    version,
    createdAt: new Date().toISOString(),
  });
  window.localStorage.setItem(
    templatesKey(),
    JSON.stringify(listSchema.parse([...all, t])),
  );
  return t;
}
