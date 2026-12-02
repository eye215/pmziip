"use client";
import { PdfPicker } from "./pdf-picker";
import { useId, useState } from "react";
import { z } from "zod";
import { autoNoticeReason } from "../../lib/connectors/auto-notice";
import { excludedBy } from "../../lib/connectors/exclude-rules";
import { RuleForm, RuleManager } from "./rule-form";
import { useRules } from "./use-rules";
import {
  EXTRACT_VERSION,
  extractCandidates,
  isTeamsPaste,
  normalizeTeamsPaste,
  typeNames,
  type Candidate,
  type CandidateType,
} from "../../lib/connectors/requirement-extract";
import {
  inboxExportSchema,
  parseInboxExport,
  type InboxExport,
  type InboxAttachment,
} from "../../lib/connectors/inbox-export";
import {
  joinSheetChunks,
  parseCsv,
  sheetCsvUrl,
} from "../../lib/connectors/sheet-source";
import { runtime, saveRecords, session } from "../records/browser-store";
import { loadCoachSource, sha256 } from "../coach-data/store";
import {
  applyCommand,
  type Command,
  type RecordsState,
} from "../records/model";
import "./intake.css";

/**
 * Requirement intake: paste (KakaoTalk / Teams / Slack / meeting notes / mail)
 * or a private Gmail·Calendar export file → rule-based candidates → the user
 * confirms → original text is saved as 원문, and (optionally) the chosen
 * candidates become 과제 drafts linked to it. Nothing is saved before confirm.
 */
type SourceType = "manual" | "mail" | "slack" | "teams" | "other";
type Message = {
  key: string;
  title: string;
  body: string;
  sourceType: SourceType;
  reference: string;
  collectedAt: string;
  requesterRole: string;
  channelLabel: string;
  duplicate: boolean;
  /** Automated notification (reason), hidden and not proposed by default. */
  auto: string | null;
  /** Sender domain (mail), used by exclusion rules. */
  domain: string | null;
  /** Collected channel; null for pasted text (never filtered). */
  channel: "gmail" | "slack" | "calendar" | null;
  /** Candidates; origin = attachment name when found in an attachment. */
  candidates: (Candidate & { origin?: string })[];
  /** Mail attachments with extracted text (Inbox.gs ≥1.6.0). */
  attachments: InboxAttachment[];
};
type Pick = {
  source: boolean;
  candidates: Record<string, { on: boolean; title: string }>;
};

/** Original text kept as 원문: body, then each attachment under its name. */
function withAttachments(m: { body: string; attachments: InboxAttachment[] }) {
  return [
    m.body,
    ...m.attachments
      .filter((a) => a.text)
      .map((a) => `[첨부: ${a.name}]\n${a.text}`),
  ].join("\n\n");
}

const channels: { id: string; label: string; type: SourceType }[] = [
  { id: "kakao", label: "카카오톡·메신저", type: "other" },
  { id: "teams", label: "Teams", type: "teams" },
  { id: "slack", label: "Slack", type: "slack" },
  { id: "meeting", label: "회의록", type: "other" },
  { id: "mail", label: "메일", type: "mail" },
  { id: "other", label: "기타", type: "other" },
];
const categoryOf: Record<
  CandidateType,
  "fix" | "improvement" | "new" | "other"
> = {
  bug: "fix",
  request: "improvement",
  change: "improvement",
  decision: "other",
  question: "other",
};
const trim = (s: string, n: number) =>
  s.length > n ? `${s.slice(0, n - 1)}…` : s;
function errorText(e: unknown) {
  if (e instanceof z.ZodError)
    return e.issues
      .slice(0, 4)
      .map((i) => `${i.path.join(".") || "파일"}: ${i.message}`)
      .join(" / ");
  return e instanceof Error ? e.message : "처리하지 못했습니다.";
}

export function RequirementIntake({ state }: { state: RecordsState }) {
  const ids = useId();
  const sheetId = (() => {
    try {
      return loadCoachSource(window.localStorage, session)?.sheetId ?? "";
    } catch {
      return "";
    }
  })();
  const [mode, setMode] = useState<"paste" | "sheet" | "file">(
    sheetId ? "sheet" : "paste",
  );
  const [text, setText] = useState("");
  const [title, setTitle] = useState("");
  const [channel, setChannel] = useState("kakao");
  const [messages, setMessages] = useState<Message[] | null>(null);
  const [picks, setPicks] = useState<Record<string, Pick>>({});
  const [makeWork, setMakeWork] = useState(false);
  const projects = state.workspace.projects.filter((p) => !p.archivedAt);
  const [projectId, setProjectId] = useState(projects[0]?.id ?? "");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  /** What the last sheet export searched (label or query) and when. */
  const [sheetRun, setSheetRun] = useState<{
    target: string;
    at: string;
    count: number;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [showAuto, setShowAuto] = useState(false);
  const [ruleFor, setRuleFor] = useState<string | null>(null);
  const rules = useRules();
  const excluded = (m: Message) =>
    excludedBy(rules, {
      title: m.title,
      body: m.body,
      domain: m.domain,
      channel: m.channel,
    });

  const isDuplicate = (body: string, reference: string) =>
    state.sources.some(
      (s) => (reference && s.reference === reference) || s.rawText === body,
    );
  function review(list: Message[]) {
    setMessages(list);
    setPicks(
      Object.fromEntries(
        list.map((m) => [
          m.key,
          {
            source:
              !m.duplicate &&
              !m.auto &&
              !excluded(m) &&
              m.candidates.length > 0,
            candidates: Object.fromEntries(
              m.candidates.map((c) => [c.key, { on: true, title: c.title }]),
            ),
          },
        ]),
      ),
    );
    setError("");
    setNotice("");
  }
  function fromPaste() {
    const body = text.trim();
    if (!body) return;
    const ch = channels.find((c) => c.id === channel)!;
    const candidates = extractCandidates(body);
    const first = (isTeamsPaste(body) ? normalizeTeamsPaste(body) : body)
      .split("\n")
      .find((l) => l.trim())!
      .trim();
    review([
      {
        key: "paste",
        title: trim(title.trim() || candidates[0]?.title || first, 200),
        body,
        sourceType: ch.type,
        reference: "",
        collectedAt: new Date().toISOString(),
        requesterRole: "",
        channelLabel: ch.label,
        duplicate: isDuplicate(body, ""),
        auto: null,
        domain: null,
        channel: null,
        attachments: [],
        candidates,
      },
    ]);
  }
  function fromExport(data: InboxExport) {
    review(
      data.items.map((it) => ({
        key: it.externalId,
        title: trim(it.title || "(제목 없음)", 200),
        body: it.body || it.title,
        sourceType:
          it.channel === "gmail"
            ? "mail"
            : it.channel === "slack"
              ? "slack"
              : "other",
        reference: it.link,
        collectedAt: it.receivedAt,
        requesterRole: it.fromDomain ? `보낸 곳 ${it.fromDomain}` : "",
        channelLabel:
          it.channel === "gmail"
            ? "Gmail"
            : it.channel === "slack"
              ? "Slack"
              : "캘린더",
        duplicate: isDuplicate(it.body || it.title, it.link),
        domain: it.fromDomain ? it.fromDomain.replace(/^@/, "") : null,
        channel: it.channel,
        attachments: it.attachments,
        ...(() => {
          const auto = autoNoticeReason(it);
          // Notifications keep their original but propose no requirement.
          return {
            auto,
            candidates: auto
              ? []
              : [
                  ...extractCandidates(`${it.title}\n\n${it.body}`),
                  // Attachment text is a separate unit; keys stay unique.
                  ...it.attachments.flatMap((a, i) =>
                    a.text
                      ? extractCandidates(a.text).map((c) => ({
                          ...c,
                          key: `a${i}:${c.key}`,
                          origin: a.name,
                        }))
                      : [],
                  ),
                ],
          };
        })(),
      })),
    );
  }
  async function fromFile(file: File) {
    try {
      fromExport(parseInboxExport(await file.text()));
    } catch (e) {
      setMessages(null);
      setError(errorText(e));
    }
  }
  /** Same link-shared sheet as GA; tab written by Inbox.gs (INBOX_SHEET=on). */
  async function fromSheet() {
    setBusy(true);
    try {
      let res: Response;
      try {
        res = await fetch(sheetCsvUrl(sheetId, "pmzip_inbox"), {
          credentials: "omit",
          cache: "no-store",
        });
      } catch {
        throw new Error(
          "시트에 연결하지 못했습니다. 네트워크를 확인해 주세요.",
        );
      }
      if (!res.ok)
        throw new Error(`시트를 읽지 못했습니다 (HTTP ${res.status}).`);
      const body = await res.text();
      if (/^\s*</.test(body))
        throw new Error(
          "시트가 링크 공유되지 않았거나 로그인 페이지가 반환되었습니다.",
        );
      const text = await joinSheetChunks(
        parseCsv(body),
        sha256,
        "pmzip.inbox-export.chunks",
        "pmzip_inbox",
      );
      const data = inboxExportSchema.parse(JSON.parse(text));
      setSheetRun({
        target: data.query.gmailLabel ?? "",
        at: data.generatedAt,
        count: data.items.length,
      });
      fromExport(data);
    } catch (e) {
      setMessages(null);
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const autoCount = (messages ?? []).filter((m) => m.auto).length;
  const excludedCount = (messages ?? []).filter(
    (m) => !m.auto && excluded(m),
  ).length;
  const hiddenCount = autoCount + excludedCount;
  /** A new rule unselects what it now hides (never selects anything). */
  function ruleAdded(message: string) {
    setNotice(message);
    setRuleFor(null);
  }
  // Hidden items (automated, excluded) are never registered unless shown.
  const chosen = (messages ?? []).filter(
    (m) => picks[m.key]?.source && (showAuto || (!m.auto && !excluded(m))),
  );
  const workCount = makeWork
    ? chosen.reduce(
        (n, m) =>
          n + Object.values(picks[m.key].candidates).filter((c) => c.on).length,
        0,
      )
    : 0;

  async function save() {
    if (busy || !chosen.length) return;
    if (makeWork && !projectId) {
      setError("과제 초안을 만들 프로젝트를 골라 주세요.");
      return;
    }
    setBusy(true);
    try {
      await saveRecords((s) => {
        let next = s;
        for (const m of chosen) {
          const before = new Set(next.sources.map((x) => x.id));
          const sourceCmd: Command = {
            type: "source.save",
            data: {
              title: m.title.trim() || "(제목 없음)",
              rawText: withAttachments(m).slice(0, 100000),
              sourceType: m.sourceType,
              reference: m.reference,
              collectedAt: m.collectedAt,
              requesterRole: m.requesterRole,
              sensitivity: "internal",
            },
          };
          next = applyCommand(next, sourceCmd, runtime);
          const sourceId = next.sources.find((x) => !before.has(x.id))!.id;
          if (!makeWork) continue;
          for (const c of m.candidates) {
            const p = picks[m.key].candidates[c.key];
            if (!p?.on) continue;
            next = applyCommand(
              next,
              {
                type: "initiative.save",
                data: {
                  projectId,
                  title: trim(p.title.trim() || c.title, 200),
                  problem: c.evidence,
                  targetSegment: "",
                  expectedChange: "",
                  category: categoryOf[c.type],
                  priority: "medium",
                  assignee: "",
                  contribution: "",
                  decisionReason: c.type === "decision" ? c.evidence : "",
                  alternative: "",
                  plannedAt: null,
                  targetMonth: null,
                  status: "draft",
                },
                sourceIds: [sourceId],
              },
              runtime,
            );
          }
        }
        // Several commands, one commit: the stored revision advances by one.
        return { ...next, revision: s.revision + 1 };
      }, state.revision);
      setNotice(
        `원문 ${chosen.length}건${workCount ? `, 과제 초안 ${workCount}건` : ""}을 등록했습니다.`,
      );
      setMessages(null);
      setText("");
      setTitle("");
    } catch (e) {
      // Keep the review so nothing has to be redone.
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="panel intake" aria-labelledby={`${ids}-h`}>
      <h2 id={`${ids}-h`}>요구사항 수집</h2>
      <p className="subtle">
        붙여넣거나 Gmail·캘린더 파일을 올리면 규칙({EXTRACT_VERSION})으로
        요구사항 후보를 찾습니다. 확인한 것만 원문으로 등록하고, 원하면 과제
        초안도 만듭니다. AI는 쓰지 않으며 원문은 그대로 보존합니다.
      </p>
      <div className="segmented" role="group" aria-label="수집 방법">
        <button
          type="button"
          aria-pressed={mode === "paste"}
          onClick={() => setMode("paste")}
        >
          붙여넣기
        </button>
        <button
          type="button"
          aria-pressed={mode === "sheet"}
          onClick={() => setMode("sheet")}
        >
          Gmail·캘린더 (시트)
        </button>
        <button
          type="button"
          aria-pressed={mode === "file"}
          onClick={() => setMode("file")}
        >
          Gmail·캘린더 파일
        </button>
      </div>
      {mode === "sheet" ? (
        <>
          <p className="subtle">
            GA와 같은 공유 시트의 pmzip_inbox 탭(Inbox.gs, 스크립트 속성
            INBOX_SHEET=on)에서 메일·회의 메모를 읽습니다. 링크가 있는 누구나 볼
            수 있으므로 인용·서명은 빼고 이메일·전화번호는 가린 상태로
            기록됩니다.
          </p>
          {sheetId ? (
            <div className="actions">
              <button
                type="button"
                onClick={() => void fromSheet()}
                disabled={busy}
              >
                시트에서 새 메일 확인
              </button>
            </div>
          ) : null}
          {sheetId && sheetRun ? (
            <p className="subtle" role="note">
              마지막 수집:{" "}
              {new Date(sheetRun.at).toLocaleString("ko-KR", {
                timeZone: "Asia/Seoul",
              })}{" "}
              ·{" "}
              {sheetRun.target.startsWith("query: ")
                ? `Gmail 검색식 ${sheetRun.target.slice(7)}`
                : `Gmail 라벨 ${sheetRun.target || "PMZIP"}`}{" "}
              · {sheetRun.count}건
              {sheetRun.count === 0 ? " — 가져온 메일·메시지가 없습니다." : ""}
              <br />
              가져올 라벨은 시트 메뉴 PM.zip &gt; 가져올 Gmail 라벨 고르기(여러
              개 선택)에서 체크해 고른 뒤 &lsquo;저장하고 지금 가져오기&rsquo;를
              누르세요. 고른 라벨은 <strong>pmzip_settings</strong> 탭에도
              체크로 남습니다.{" "}
              <a
                href={`https://docs.google.com/spreadsheets/d/${encodeURIComponent(sheetId)}/edit`}
                target="_blank"
                rel="noreferrer noopener"
              >
                시트 열기
              </a>
            </p>
          ) : sheetId ? null : (
            <p className="empty-state">
              먼저 설정에서 GA 시트를 연결해 주세요.
            </p>
          )}
        </>
      ) : mode === "paste" ? (
        <>
          <div className="field-grid">
            <div className="field">
              <label htmlFor={`${ids}-ch`}>어디서 온 내용인가요</label>
              <select
                id={`${ids}-ch`}
                value={channel}
                onChange={(e) => setChannel(e.target.value)}
              >
                {channels.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor={`${ids}-title`}>원문 제목 (선택)</label>
              <input
                id={`${ids}-title`}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
          </div>
          <PdfPicker
            onInsert={(t, name) => {
              setText((cur) => (cur.trim() ? `${cur.trimEnd()}\n\n${t}` : t));
              setTitle((cur) => cur || name.replace(/\.pdf$/i, ""));
              setMessages(null);
            }}
          />
          <div className="field">
            <label htmlFor={`${ids}-text`}>붙여넣을 내용</label>
            <textarea
              id={`${ids}-text`}
              value={text}
              onChange={(e) => {
                setText(e.target.value);
                setMessages(null);
              }}
            />
          </div>
          <div className="actions">
            <button type="button" onClick={fromPaste} disabled={!text.trim()}>
              요구사항 후보 찾기
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="subtle">
            Apps Script 웹앱(나만 접근) 주소 끝에 <code>?inbox=1</code>을 붙여
            열면 받는 pmzip-inbox-export.json을 올립니다. 메일 본문은 이
            브라우저에만 저장됩니다.
          </p>
          <div className="field">
            <label htmlFor={`${ids}-file`}>Gmail·캘린더 내보내기 파일</label>
            <input
              id={`${ids}-file`}
              type="file"
              accept=".json,application/json"
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void fromFile(f);
                // Allow choosing the same file again (e.g. after new mail).
                e.target.value = "";
              }}
            />
          </div>
        </>
      )}
      {error && (
        <p role="alert" className="error-box">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="notice">
          {notice}
        </p>
      )}
      <RuleManager onDone={ruleAdded} />
      {messages && (
        <div className="intake-review">
          <p role="status">
            {messages.length}건 · 후보{" "}
            {messages.reduce((n, m) => n + m.candidates.length, 0)}개
            {messages.some((m) => m.duplicate)
              ? ` · 이미 수집함에 있음 ${messages.filter((m) => m.duplicate).length}건`
              : ""}
            {autoCount ? ` · 자동 알림 ${autoCount}건` : ""}
            {excludedCount ? ` · 제외 규칙 ${excludedCount}건` : ""}
          </p>
          {hiddenCount ? (
            <div className="actions">
              <button
                type="button"
                aria-pressed={showAuto}
                onClick={() => setShowAuto(!showAuto)}
              >
                {showAuto
                  ? `숨긴 ${hiddenCount}건 숨기기`
                  : `숨긴 ${hiddenCount}건 보기`}
              </button>
              <span className="subtle">
                자동 알림과 제외 규칙에 맞는 항목은 후보를 만들지 않고 기본으로
                선택하지 않습니다.
              </span>
            </div>
          ) : null}
          {messages
            .filter((m) => showAuto || (!m.auto && !excluded(m)))
            .map((m) => {
              const pick = picks[m.key];
              const rule = m.auto ? null : excluded(m);
              return (
                <article
                  key={m.key}
                  className="record-row"
                  aria-label={`${m.title} 수집 후보`}
                >
                  <label className="check">
                    <input
                      type="checkbox"
                      checked={pick?.source ?? false}
                      disabled={m.duplicate}
                      onChange={(e) =>
                        setPicks({
                          ...picks,
                          [m.key]: { ...pick, source: e.target.checked },
                        })
                      }
                    />
                    <span>
                      <strong>{m.title}</strong>
                      <span className="subtle">
                        {" "}
                        · {m.channelLabel} · {m.collectedAt.slice(0, 10)}
                        {m.requesterRole ? ` · ${m.requesterRole}` : ""}
                        {m.duplicate ? " · 이미 등록됨" : ""}
                        {m.auto ? ` · 자동 알림(${m.auto})` : ""}
                        {rule ? ` · 제외 규칙(${rule.label})` : ""}
                      </span>
                    </span>
                  </label>
                  {m.attachments.length > 0 && (
                    <p className="subtle intake-attach">
                      첨부{" "}
                      {m.attachments
                        .map(
                          (x) =>
                            `${x.name} (${x.note ?? `${x.text.length.toLocaleString("ko-KR")}자`})`,
                        )
                        .join(" · ")}
                    </p>
                  )}
                  {m.candidates.length && !rule ? (
                    <ul className="intake-candidates">
                      {m.candidates.map((c) => {
                        const cp = pick?.candidates[c.key];
                        return (
                          <li key={c.key}>
                            <label className="check">
                              <input
                                type="checkbox"
                                checked={cp?.on ?? false}
                                disabled={!pick?.source || !makeWork}
                                aria-label={`${c.title} 과제 초안`}
                                onChange={(e) =>
                                  setPicks({
                                    ...picks,
                                    [m.key]: {
                                      ...pick,
                                      candidates: {
                                        ...pick.candidates,
                                        [c.key]: {
                                          ...cp,
                                          on: e.target.checked,
                                        },
                                      },
                                    },
                                  })
                                }
                              />
                              <span className={`intake-type intake-${c.type}`}>
                                {typeNames[c.type]}
                              </span>
                              {c.origin && (
                                <span className="intake-origin">
                                  첨부 {c.origin}
                                </span>
                              )}
                            </label>
                            <input
                              className="intake-title"
                              aria-label="후보 제목"
                              value={cp?.title ?? c.title}
                              disabled={!pick?.source || !makeWork}
                              onChange={(e) =>
                                setPicks({
                                  ...picks,
                                  [m.key]: {
                                    ...pick,
                                    candidates: {
                                      ...pick.candidates,
                                      [c.key]: { ...cp, title: e.target.value },
                                    },
                                  },
                                })
                              }
                            />
                            <span className="subtle">
                              {c.due ? `기한: ${c.due} · ` : ""}근거:{" "}
                              {c.matched.join(", ")}
                            </span>
                          </li>
                        );
                      })}
                    </ul>
                  ) : (
                    <p className="subtle">
                      {m.auto
                        ? "자동 알림이라 요구사항 후보를 만들지 않았습니다. 필요하면 원문만 등록하세요."
                        : rule
                          ? "제외 규칙에 맞아 요구사항 후보를 만들지 않았습니다. 필요하면 원문만 등록하세요."
                          : "요구사항 후보를 찾지 못했습니다. 필요하면 원문만 등록하세요."}
                    </p>
                  )}
                  <details>
                    <summary>원문 보기</summary>
                    <pre>{trim(m.body, 4000)}</pre>
                  </details>
                  {m.channel && m.channel !== "calendar" && !rule && (
                    <div className="actions">
                      <button
                        type="button"
                        aria-expanded={ruleFor === m.key}
                        onClick={() =>
                          setRuleFor(ruleFor === m.key ? null : m.key)
                        }
                      >
                        이런 메일 제외
                      </button>
                    </div>
                  )}
                  {ruleFor === m.key && (
                    <RuleForm
                      channel={m.channel === "slack" ? "slack" : "gmail"}
                      field={m.domain ? "domain" : "title"}
                      text={m.domain ?? m.title.slice(0, 40)}
                      onDone={ruleAdded}
                    />
                  )}
                </article>
              );
            })}
          <label className="check">
            <input
              type="checkbox"
              checked={makeWork}
              onChange={(e) => setMakeWork(e.target.checked)}
            />
            선택한 후보로 과제 초안도 만들기
          </label>
          {makeWork && (
            <div className="field">
              <label htmlFor={`${ids}-proj`}>과제 프로젝트</label>
              <select
                id={`${ids}-proj`}
                value={projectId}
                onChange={(e) => setProjectId(e.target.value)}
              >
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          <div className="actions intake-submit">
            <button
              type="button"
              className="primary"
              onClick={save}
              disabled={busy || !chosen.length}
            >
              {busy
                ? "등록 중…"
                : `수집함에 등록 (원문 ${chosen.length}건${makeWork ? ` · 과제 초안 ${workCount}건` : ""})`}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
