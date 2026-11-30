"use client";
import { session } from "../records/browser-store";
import {
  latestSnapshots,
  loadCoach,
  loadCoachSource,
} from "../coach-data/store";
import { latestFin, loadFin, finSourceKey } from "../public-financials/store";
import {
  latestPoints,
  loadMarket,
  marketSourceKey,
} from "../market-share/store";
import { loadCoachDb } from "../coach-db/store";
import {
  fingerprintOf,
  registrySchema,
  type Registry,
  type SourceFacts,
} from "../../lib/analytics/sources";

type Project = { id: string; name: string; kind: string; timezone: string };
const safe = <T>(f: () => T, d: T): T => {
  try {
    return f();
  } catch {
    return d;
  }
};
const minMax = (xs: string[]) => {
  const s = xs.filter(Boolean).sort();
  return { min: s[0] ?? null, max: s.at(-1) ?? null };
};

/** Facts of the connected sources, read from what this browser stores. */
export function derivedFacts(projects: Project[]): SourceFacts[] {
  const out: SourceFacts[] = [];
  const st = window.localStorage;
  // GA4 via the Apps Script sheet: one source per Coach project.
  const coach = safe(() => loadCoach(st, session).state, null);
  const coachSrc = safe(() => loadCoachSource(st, session), null);
  for (const p of projects.filter((x) => x.kind === "coach")) {
    const snaps = coach
      ? latestSnapshots(coach, p.id).map((x) => x.latest)
      : [];
    const linked = coachSrc?.projectId === p.id;
    if (!snaps.length && !linked) continue;
    const start = minMax(snaps.map((s) => s.period.startDate));
    const end = minMax(snaps.map((s) => s.period.endDate));
    out.push({
      key: `ga4:${p.id}`,
      projectId: p.id,
      name: `${p.name} GA4`,
      type: "ga4_sheet",
      extractedAt: minMax(snaps.map((s) => s.generatedAt)).max,
      periodStart: start.min,
      periodEnd: end.max,
      timezone: snaps.find((s) => s.propertyTimeZone)?.propertyTimeZone ?? null,
      grain: "기간 합계(최근 7일·월)",
      sourceVersion: snaps[0]?.definitionVersion ?? null,
      sampled: "unknown",
      testExcluded: "unknown",
      quality: !snaps.length
        ? "none"
        : coachSrc?.lastOk === false
          ? "warn"
          : "ok",
      qualityNote: !snaps.length
        ? "연결됨, 아직 동기화한 기간 없음"
        : `${snaps.length}개 기간 · 정의 ${snaps[0].definitionVersion} 검증됨${coachSrc?.lastOk === false ? " · 마지막 동기화 실패" : ""}`,
      fingerprint: snaps.length
        ? fingerprintOf(snaps.map((s) => s.contentHash).sort())
        : null,
      filters:
        "GALAXY_COACH_SCREEN · 시작 GALAXY_COACH_SIMULATION · 완료 GALAXY_COACH_REPORT",
      mapping: "coach-ga4 정의(고정)",
      derived: true,
    });
  }
  const fin = safe(() => latestFin(loadFin(st, session).state), null);
  const finLinked = !!st.getItem(finSourceKey(session));
  if (fin || finLinked) {
    const q = minMax(
      (fin?.file.rows ?? []).map((r) => `${r.year}-Q${r.quarter}`),
    );
    out.push({
      key: "dart",
      projectId: null,
      name: `공시 실적 (${(fin?.file.companies ?? []).map((c) => c.corpName).join(", ") || "회사 미정"})`,
      type: "dart",
      extractedAt: fin?.file.generatedAt ?? null,
      periodStart: q.min,
      periodEnd: q.max,
      timezone: "Asia/Seoul",
      grain: "분기",
      sourceVersion: fin
        ? `${fin.file.source} · ${fin.file.generator.version}`
        : null,
      sampled: "no",
      testExcluded: "no",
      quality: fin ? "ok" : "none",
      qualityNote: fin
        ? `${fin.file.rows.length}행 · 4분기는 연간−누적 계산 포함 가능`
        : "연결됨, 아직 동기화 없음",
      fingerprint: fin ? fin.contentHash.slice(0, 16) : null,
      filters: "",
      mapping: "매출·영업이익·순이익(연결/별도)",
      derived: true,
    });
  }
  const pts = safe(() => latestPoints(loadMarket(st, session).state), []);
  const mLinked = !!st.getItem(marketSourceKey(session));
  if (pts.length || mLinked) {
    const m = minMax(pts.map((x) => x.month));
    out.push({
      key: "statcounter",
      projectId: null,
      name: "국가별 제조사 점유율",
      type: "statcounter",
      extractedAt: null,
      periodStart: m.min,
      periodEnd: m.max,
      timezone: "UTC",
      grain: "월 · 국가",
      sourceVersion: "StatCounter mobile-vendor-share",
      sampled: "unknown",
      testExcluded: "unknown",
      quality: pts.length ? "ok" : "none",
      qualityNote: pts.length
        ? `${new Set(pts.map((x) => x.country)).size}개국 · 웹 사용 기준(판매량 아님)`
        : "연결됨, 아직 동기화 없음",
      fingerprint: pts.length
        ? fingerprintOf([
            pts.length,
            m.min,
            m.max,
            pts.reduce((n, x) => n + (x.share ?? 0), 0),
          ])
        : null,
      filters: "",
      mapping: "",
      derived: true,
    });
  }
  const db = safe(() => loadCoachDb(st, session), null);
  if (db) {
    const months = db.global.map((g) => g.year_month);
    out.push({
      key: "coach_db",
      projectId: projects.find((p) => p.kind === "coach")?.id ?? null,
      name: "Galaxy Coach DB 세션",
      type: "mongo_json",
      extractedAt: db.generatedAt,
      periodStart: months[0] ?? null,
      periodEnd: months.at(-1) ?? null,
      timezone: db.config.timeZone,
      grain: "세션 → 월·국가·버전",
      sourceVersion: db.calcVersion,
      sampled: "no",
      testExcluded: db.config.testChannels.length ? "yes" : "unknown",
      quality: db.quality.some(
        (q) => /실패|오류|누락|불일치/.test(q.check) && q.count > 0,
      )
        ? "warn"
        : "ok",
      qualityNote: `${db.files.map((f) => f.name).join(", ")} · 품질 점검 ${db.quality.length}항목`,
      fingerprint: db.inputHash.slice(0, 16),
      filters: [
        db.config.includeChannels.length
          ? `채널 ${db.config.includeChannels.join(" ")}`
          : "채널 전체",
        db.config.includeDeleted ? "삭제 포함" : "삭제 제외",
      ].join(" · "),
      mapping: "V1 Stage / V2 Sales 규칙(coach-db-1.0)",
      derived: true,
    });
  }
  return out;
}

export const registryKey = () =>
  `pmzip:data-sources:v1:${session.ownerId}:${session.workspaceId}`;
export function loadRegistry(): Registry {
  const empty: Registry = {
    schemaVersion: 1,
    ownerId: session.ownerId,
    workspaceId: session.workspaceId,
    overrides: {},
    manual: [],
  };
  try {
    const raw = window.localStorage.getItem(registryKey());
    return raw ? registrySchema.parse(JSON.parse(raw)) : empty;
  } catch {
    return empty;
  }
}
export function saveRegistry(r: Registry) {
  window.localStorage.setItem(
    registryKey(),
    JSON.stringify(registrySchema.parse(r)),
  );
  window.dispatchEvent(new Event("pmzip:view"));
}
