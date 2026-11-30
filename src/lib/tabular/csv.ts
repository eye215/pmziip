/**
 * Streaming CSV/TSV parser (RFC 4180 quotes, CRLF/LF, newlines inside
 * quotes, BOM), safe across any chunk boundary. The delimiter is detected
 * on the first non-comment line (tab, comma, semicolon). "#" comment lines
 * before the header (GA4 exports) are skipped.
 */
const FIELD_START = 0;
const UNQUOTED = 1;
const QUOTED = 2;
const QUOTE_IN_QUOTED = 3;
const COMMENT = 4;

export class CsvParser {
  private state = FIELD_START;
  private field = "";
  private row: string[] = [];
  private delim: string | null;
  private probe = "";
  private bomChecked = false;
  private skipLF = false;
  private lineStart = true;
  rows = 0;
  constructor(
    private emit: (row: string[]) => void,
    delimiter: string | null = null,
  ) {
    this.delim = delimiter;
  }
  get delimiter() {
    return this.delim;
  }
  private detect(text: string) {
    const line =
      text.split(/\r?\n/).find((l) => l.trim() && !l.startsWith("#")) ?? "";
    let best = ",";
    let max = 0;
    for (const c of ["\t", ",", ";"]) {
      const n = line.split(c).length - 1;
      if (n > max) {
        max = n;
        best = c;
      }
    }
    this.delim = best;
  }
  private endField() {
    this.row.push(this.field);
    this.field = "";
  }
  private endRow() {
    this.endField();
    const r = this.row;
    this.row = [];
    this.lineStart = true;
    if (r.length === 1 && r[0] === "") return; // blank line
    this.rows++;
    this.emit(r);
  }
  push(chunk: string) {
    if (!this.bomChecked && chunk) {
      if (chunk.charCodeAt(0) === 0xfeff) chunk = chunk.slice(1);
      this.bomChecked = true;
    }
    if (this.delim === null) {
      this.probe += chunk;
      const body = this.probe.replace(/^(#[^\n]*\n)+/, "");
      if (!body.includes("\n") && this.probe.length < 1 << 16) return;
      chunk = this.probe;
      this.probe = "";
      this.detect(chunk);
    }
    const d = this.delim!;
    for (let i = 0; i < chunk.length; i++) {
      const c = chunk[i];
      if (this.skipLF) {
        this.skipLF = false;
        if (c === "\n") continue;
      }
      let s = this.state;
      if (s === COMMENT) {
        if (c === "\n" || c === "\r") {
          this.state = FIELD_START;
          this.lineStart = true;
          if (c === "\r") this.skipLF = true;
        }
        continue;
      }
      if (s === QUOTED) {
        if (c === '"') this.state = QUOTE_IN_QUOTED;
        else this.field += c;
        continue;
      }
      if (s === QUOTE_IN_QUOTED) {
        if (c === '"') {
          this.field += '"';
          this.state = QUOTED;
          continue;
        }
        s = UNQUOTED; // closing quote seen; c is handled as unquoted
      }
      if (s === FIELD_START) {
        if (
          c === "#" &&
          this.lineStart &&
          this.rows === 0 &&
          this.row.length === 0
        ) {
          this.state = COMMENT;
          continue;
        }
        this.lineStart = false;
        if (c === '"') {
          this.state = QUOTED;
          continue;
        }
      }
      // unquoted content
      if (c === d) {
        this.endField();
        this.state = FIELD_START;
      } else if (c === "\n" || c === "\r") {
        this.endRow();
        this.state = FIELD_START;
        if (c === "\r") this.skipLF = true;
      } else {
        this.field += c;
        this.state = UNQUOTED;
      }
    }
  }
  end() {
    if (this.delim === null) {
      const t = this.probe;
      this.probe = "";
      this.detect(t);
      if (t) this.push(t);
    }
    if (this.state === QUOTED)
      throw new Error("따옴표가 닫히지 않은 채 파일이 끝났습니다.");
    if (this.field !== "" || this.row.length) this.endRow();
  }
}

/** Unique column names: blanks → column_N, repeats → name_2, name_3… */
export function headerNames(raw: string[]) {
  const seen = new Map<string, number>();
  return raw.map((h, i) => {
    const base = h.trim() || `column_${i + 1}`;
    const n = (seen.get(base) ?? 0) + 1;
    seen.set(base, n);
    return n === 1 ? base : `${base}_${n}`;
  });
}
