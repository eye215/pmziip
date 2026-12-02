/**
 * PDF → text, page by page, entirely in the browser (pdf.js). Nothing is
 * sent anywhere. Image-only (scanned) pages come back empty: there is no
 * OCR. Scripts and XFA forms in the PDF are not run.
 */
export type PdfText = {
  pageCount: number;
  pages: { n: number; text: string }[];
  /** Pages beyond maxPages were not read. */
  truncated: boolean;
};

type Item = { str?: string; hasEOL?: boolean };

/** Joins pdf.js text items into lines; collapses runs of blank lines. */
export function joinItems(items: Item[]): string {
  let out = "";
  for (const it of items) {
    if (typeof it.str !== "string") continue;
    out += it.str;
    if (it.hasEOL) out += "\n";
  }
  return out
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

export const PDF_MAX_BYTES = 50 * 1024 * 1024;

export async function extractPdfText(
  file: Blob,
  opts: {
    maxPages?: number;
    onPage?: (done: number, total: number) => void;
  } = {},
): Promise<PdfText> {
  if (file.size > PDF_MAX_BYTES)
    throw new Error("PDF는 50MB까지 읽을 수 있습니다.");
  const pdfjs = await import("pdfjs-dist");
  if (!pdfjs.GlobalWorkerOptions.workerSrc)
    pdfjs.GlobalWorkerOptions.workerSrc = new URL(
      "pdfjs-dist/build/pdf.worker.min.mjs",
      import.meta.url,
    ).toString();
  const data = new Uint8Array(await file.arrayBuffer());
  const task = pdfjs.getDocument({
    data,
    disableFontFace: true,
    enableXfa: false,
  });
  let doc;
  try {
    doc = await task.promise;
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    if (name === "PasswordException")
      throw new Error("암호가 걸린 PDF는 읽을 수 없습니다.");
    throw new Error("PDF를 읽지 못했습니다. 파일이 손상되었을 수 있습니다.");
  }
  try {
    const max = Math.min(doc.numPages, opts.maxPages ?? 300);
    const pages: PdfText["pages"] = [];
    for (let n = 1; n <= max; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      pages.push({ n, text: joinItems(content.items as Item[]) });
      page.cleanup();
      opts.onPage?.(n, max);
    }
    return { pageCount: doc.numPages, pages, truncated: max < doc.numPages };
  } finally {
    void task.destroy();
  }
}
