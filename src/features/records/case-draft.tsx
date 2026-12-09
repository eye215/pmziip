"use client";

import { useState } from "react";
import {
  draftCase,
  type DraftField,
  type DraftSource,
  type FieldDraft,
} from "../../lib/portfolio/draft";

const names: Record<DraftField, string> = {
  problem: "문제",
  contribution: "개인 기여",
  releasedAt: "배포 일시",
  changeSummary: "바뀐 점",
  retro: "아쉬운 점",
};

/**
 * Initiative editor helper: fill the empty case fields from the linked
 * originals by rule. Shows where each value came from; saving is still the
 * editor's own "확인하고 저장".
 */
export function CaseDraft({
  sources,
  category,
  releasedAt,
  current,
  apply,
}: {
  sources: DraftSource[];
  category: "fix" | "improvement" | "new" | "other";
  releasedAt: string | null;
  current: Record<DraftField, string>;
  apply: (filled: FieldDraft[]) => void;
}) {
  const [done, setDone] = useState<FieldDraft[] | null>(null);
  if (!sources.length)
    return (
      <p className="subtle auto-hint">
        아래 &apos;연결 원문&apos;에서 이 과제의 메일·Slack 원문을 고르면
        문제·개인 기여·배포 정보를 원문에서 초안으로 채울 수 있어요.
      </p>
    );
  return (
    <div className="auto-fill">
      <p>
        <strong>연결 원문 {sources.length}건에서 초안 채우기</strong> — 비어
        있는 칸만 채웁니다. 규칙으로 찾은 초안이니 저장 전에 꼭 확인해 주세요.
      </p>
      <div className="actions">
        <button
          type="button"
          onClick={() => {
            const drafts = draftCase({
              sources,
              category,
              releasedAt,
              timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
            }).filter((d) => !current[d.field].trim());
            apply(drafts);
            setDone(drafts);
          }}
        >
          원문에서 초안 채우기
        </button>
      </div>
      {done && (
        <div role="status">
          {done.length ? (
            <ul aria-label="채운 초안">
              {done.map((d) => (
                <li key={d.field}>
                  <b>{names[d.field]}</b> ← {d.from.join(", ")} · {d.why}
                </li>
              ))}
            </ul>
          ) : (
            <p className="subtle">
              채울 빈 칸이 없거나 원문에서 찾지 못했습니다.
            </p>
          )}
        </div>
      )}
    </div>
  );
}
