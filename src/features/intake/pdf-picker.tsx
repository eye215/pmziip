"use client";

import { useId, useState } from "react";
import { extractPdfText, type PdfText } from "../../lib/pdf/extract";

const MAX_INSERT = 90_000; // stays under the 100,000-char source limit

/**
 * Quick capture: pick a PDF, read its text in this browser only, choose the
 * pages to keep, and put them into "붙여넣을 내용". The file is not stored or
 * sent anywhere; only the inserted text is kept when the source is saved.
 */
export function PdfPicker({
  onInsert,
}: {
  onInsert: (text: string, fileName: string) => void;
}) {
  const ids = useId();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [doc, setDoc] = useState<(PdfText & { name: string }) | null>(null);
  const [picked, setPicked] = useState<Set<number>>(new Set());

  async function read(f: File) {
    setError("");
    setDoc(null);
    setBusy("PDF를 여는 중…");
    try {
      const r = await extractPdfText(f, {
        onPage: (d, t) => setBusy(`글자 읽는 중… ${d}/${t}쪽`),
      });
      const withText = r.pages.filter((p) => p.text.trim());
      if (!withText.length)
        throw new Error(
          "글자가 없는 PDF입니다(스캔본·이미지). 글자 인식(OCR)은 지원하지 않으니 필요한 부분을 직접 옮겨 적어 주세요.",
        );
      setDoc({ ...r, name: f.name });
      setPicked(new Set(withText.map((p) => p.n)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "PDF를 읽지 못했습니다.");
    } finally {
      setBusy(null);
    }
  }

  const chosen = doc?.pages.filter((p) => picked.has(p.n) && p.text.trim());
  const total = (chosen ?? []).reduce((n, p) => n + p.text.length, 0);

  return (
    <div className="pdf-picker">
      <div className="field">
        <label htmlFor={`${ids}-pdf`}>PDF에서 글 가져오기 (선택)</label>
        <input
          id={`${ids}-pdf`}
          type="file"
          accept=".pdf,application/pdf"
          disabled={busy !== null}
          onChange={(e) => {
            const el = e.target;
            const f = el.files?.[0];
            if (f) void read(f).finally(() => (el.value = ""));
          }}
        />
        <p className="subtle">
          파일은 이 브라우저 안에서만 읽고 어디에도 올리지 않습니다. 고른 쪽의
          글자만 아래 내용 칸에 들어갑니다.
        </p>
      </div>
      {busy && (
        <p role="status" className="subtle">
          {busy}
        </p>
      )}
      {error && (
        <p role="alert" className="error-box">
          {error}
        </p>
      )}
      {doc && chosen && (
        <fieldset className="pdf-pages">
          <legend>
            {doc.name} · {doc.pageCount}쪽
            {doc.truncated ? ` (앞 ${doc.pages.length}쪽만 읽음)` : ""} — 넣을
            쪽을 고르세요
          </legend>
          <div className="pdf-tools">
            <button
              type="button"
              onClick={() =>
                setPicked(
                  new Set(
                    doc.pages.filter((p) => p.text.trim()).map((p) => p.n),
                  ),
                )
              }
            >
              모두 선택
            </button>
            <button type="button" onClick={() => setPicked(new Set())}>
              모두 해제
            </button>
          </div>
          <ul>
            {doc.pages.map((p) => (
              <li key={p.n}>
                <label className="check">
                  <input
                    type="checkbox"
                    disabled={!p.text.trim()}
                    checked={picked.has(p.n)}
                    onChange={(e) => {
                      const next = new Set(picked);
                      if (e.target.checked) next.add(p.n);
                      else next.delete(p.n);
                      setPicked(next);
                    }}
                  />
                  <span>
                    <b>{p.n}쪽</b>{" "}
                    {p.text.trim()
                      ? p.text.replace(/\s+/g, " ").slice(0, 120) +
                        (p.text.length > 120 ? "…" : "")
                      : "(글자 없음)"}
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <div className="pdf-tools">
            <button
              type="button"
              className="primary"
              disabled={!chosen.length}
              onClick={() => {
                const text = chosen
                  .map((p) => `[${doc.name} ${p.n}쪽]\n${p.text}`)
                  .join("\n\n");
                onInsert(
                  text.length > MAX_INSERT
                    ? `${text.slice(0, MAX_INSERT)}\n…(길어서 뒷부분 생략)`
                    : text,
                  doc.name,
                );
                setDoc(null);
              }}
            >
              고른 {chosen.length}쪽 넣기
            </button>
            <span className="subtle">
              {total.toLocaleString("ko-KR")}자
              {total > MAX_INSERT
                ? ` — ${MAX_INSERT.toLocaleString("ko-KR")}자까지만 들어갑니다`
                : ""}
            </span>
          </div>
        </fieldset>
      )}
    </div>
  );
}
