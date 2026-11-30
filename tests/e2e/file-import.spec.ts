import { test, expect, type Page } from "@playwright/test";

// Synthetic files only.
test.beforeEach(async ({ page }) => {
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    // The import worker is loaded from a blob: URL (WebKit routes those too).
    if (url.protocol === "blob:" || url.protocol === "data:")
      return route.continue();
    if (!["127.0.0.1", "localhost"].includes(url.hostname))
      return route.abort();
    return route.continue();
  });
});
async function tab(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "워크스페이스 메뉴" })
    .getByRole("button", { name, exact: true })
    .click();
}
async function register(page: Page, name: string) {
  const panel = page.getByRole("region", { name: "데이터 소스" });
  await panel.getByRole("button", { name: "데이터 소스 직접 등록" }).click();
  await panel.getByLabel("데이터 소스명").fill(name);
  await panel.getByLabel("데이터 유형").selectOption("ga4_file");
  await panel.getByRole("button", { name: "등록", exact: true }).click();
  return panel.getByRole("listitem").filter({ hasText: name });
}

test("file import: CSV in a worker, bad rows apart, preview, duplicate refused", async ({
  page,
}) => {
  await page.goto("/");
  await tab(page, "설정");
  const card = await register(page, "합성 GA4 CSV");
  const csv =
    "# GA4\nDate,Country,Users\n20260101,KR,10\n20260102,US,11,extra\n20260103,JP,12\n";
  const input = card.getByLabel(
    "합성 GA4 CSV 파일 가져오기 (CSV·TSV·XLSX·JSON)",
  );
  await input.setInputFiles({
    name: "ga4.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
  await expect(
    card.getByText(/2행을 가져왔습니다 · 오류 행 1개/),
  ).toBeVisible();
  await card.getByText(/미리보기 · ga4.csv · 2행 · 열 3개/).click();
  await expect(
    card.getByRole("table", { name: "합성 GA4 CSV 미리보기" }),
  ).toContainText("JP");
  await input.setInputFiles({
    name: "ga4-again.csv",
    mimeType: "text/csv",
    buffer: Buffer.from(csv),
  });
  await expect(card.getByText(/같은 파일이 이미 있습니다/)).toBeVisible();
  const storage = page.getByRole("region", { name: "분석 데이터 저장소" });
  await expect(
    storage.getByRole("table", { name: "저장된 가져오기" }),
  ).toContainText("ga4.csv");
});

test("file import: 60MB CSV keeps the page responsive and can be cancelled", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "chromium-desktop", "one browser is enough");
  test.setTimeout(180_000);
  const { writeFile } = await import("node:fs/promises");
  const line = "20260101,KR,합성 시나리오 이름이 조금 긴 행,123,456,789\n";
  const big =
    "Date,Country,Scenario,A,B,C\n" +
    line.repeat(Math.ceil(60_000_000 / Buffer.byteLength(line)));
  const path = info.outputPath("big.csv");
  await writeFile(path, big);
  await page.goto("/");
  await tab(page, "설정");
  const card = await register(page, "합성 대용량");
  // Watch the longest gap between animation frames while importing.
  await page.evaluate(() => {
    const w = window as unknown as { maxGap: number; stop: boolean };
    w.maxGap = 0;
    w.stop = false;
    let last = performance.now();
    const tick = (t: number) => {
      w.maxGap = Math.max(w.maxGap, t - last);
      last = t;
      if (!w.stop) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await card
    .getByLabel("합성 대용량 파일 가져오기 (CSV·TSV·XLSX·JSON)")
    .setInputFiles(path);
  await expect(
    card.getByRole("progressbar", { name: "가져오기 진행률" }),
  ).toBeVisible();
  await expect(
    card.getByRole("status").filter({ hasText: /\d+% · [\d,]+행/ }),
  ).toBeVisible();
  await page.waitForFunction(
    () => {
      const p = document.querySelector("progress");
      return p && Number(p.value) > 0.2;
    },
    null,
    { timeout: 120_000 },
  );
  await card.getByRole("button", { name: "취소" }).click();
  await expect(
    card.getByText("가져오기를 취소했습니다. 저장된 것은 없습니다."),
  ).toBeVisible({ timeout: 60_000 });
  const gap = await page.evaluate(() => {
    const w = window as unknown as { maxGap: number; stop: boolean };
    w.stop = true;
    return w.maxGap;
  });
  expect(gap).toBeLessThan(500); // UI never froze for half a second
  await expect(
    page.getByRole("region", { name: "분석 데이터 저장소" }),
  ).toContainText("아직 저장된 가져오기가 없습니다");
  // Run it to the end this time.
  await card
    .getByLabel("합성 대용량 파일 가져오기 (CSV·TSV·XLSX·JSON)")
    .setInputFiles(path);
  await expect(card.getByText(/행을 가져왔습니다/)).toBeVisible({
    timeout: 150_000,
  });
});

test("field mapping: table → common sessions with status map, issues, versioned template", async ({
  page,
}) => {
  await page.goto("/");
  await tab(page, "설정");
  const card = await register(page, "합성 세션 내보내기");
  const csv = [
    "session_id,user,created_at,status,country,score",
    "s1,u1,2026-03-01 10:00,done,kr,4",
    "s1,u1,2026-03-01 10:00,done,kr,4",
    "s2,u2,2026-03-02 11:00,open,US,",
    "s3,u3,not-a-date,open,US,3",
  ].join("\n");
  await card
    .getByLabel("합성 세션 내보내기 파일 가져오기 (CSV·TSV·XLSX·JSON)")
    .setInputFiles({
      name: "sessions.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(csv),
    });
  await expect(card.getByText(/4행을 가져왔습니다/)).toBeVisible();
  await card.getByText("필드 매핑 · 공통 세션 모델로 정규화").click();
  const map = card.getByRole("table", { name: "필드 매핑" });
  await expect(map.getByLabel("세션 ID (필수) 원본 열")).toHaveValue(
    "session_id",
  );
  await expect(map.getByLabel("시작 일시 (필수) 원본 열")).toHaveValue(
    "created_at",
  );
  await map.getByLabel("사용자 ID (가명화됨) 원본 열").selectOption("user");
  await card.getByRole("button", { name: "상태값 불러오기" }).click();
  await card.getByLabel("상태 'done'").selectOption("completed");
  await card.getByRole("button", { name: "이 매핑으로 정규화" }).click();
  await expect(
    card.getByText(/세션 2개\(완료 1, 사용자 2명, 가명\) 정규화했습니다/),
  ).toBeVisible();
  const issues = card.getByRole("list", { name: "정규화 검증 결과" });
  await expect(issues).toContainText("세션 ID 중복 1건");
  await expect(issues).toContainText("잘못된 날짜 1건");
  await expect(issues).toContainText("상태값 미지정 1건");
  await card.getByRole("button", { name: "이 매핑으로 정규화" }).click();
  await expect(
    card.getByText(/이미 이 템플릿 버전으로 정규화했습니다/),
  ).toBeVisible();
  const storage = page.getByRole("region", { name: "분석 데이터 저장소" });
  await expect(
    storage.getByRole("table", { name: "저장된 가져오기" }),
  ).toContainText("sessions.csv → ");
});
