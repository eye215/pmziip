import { test, expect, type Page } from "./base";

// Synthetic Mongo export files; everything is computed in the browser.
const dir = "tests/fixtures/coach-db/";
const files = ["voice_sessions", "stage_infos", "sales_infos", "users"].map(
  (n) => `${dir}${n}.synthetic.json`,
);

test.beforeEach(async ({ page }) => {
  await page.route("**/*", async (route) => {
    const host = new URL(route.request().url()).hostname;
    if (!["127.0.0.1", "localhost"].includes(host)) return route.abort();
    return route.continue();
  });
});
async function tab(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "워크스페이스 메뉴" })
    .getByRole("button", { name, exact: true })
    .click();
}

test("Coach DB export: V1/V2 sessions → monthly metrics, quality, downloads", async ({
  page,
}) => {
  await page.goto("/");
  await tab(page, "설정");
  const panel = page.getByRole("region", {
    name: "Galaxy Coach DB 세션 가져오기",
  });
  await panel
    .getByLabel("JSON 파일 (여러 개 선택, 새 달 파일 추가 가능)")
    .setInputFiles(files);
  await expect(panel).toContainText(
    "voice_sessions.synthetic.json → voice_sessions",
  );
  await panel.getByRole("button", { name: "집계" }).click();
  await expect(panel.getByText(/집계했습니다/)).toBeVisible({
    timeout: 90_000,
  });
  await expect(panel.getByText(/집계했습니다/)).toContainText("2개월");
  await panel.getByText(/데이터 품질 점검/).click();
  await expect(
    panel.getByRole("table", { name: "데이터 품질 점검" }),
  ).toContainText("V1·V2 기간 중첩");
  const dl = page.waitForEvent("download");
  await panel.getByRole("button", { name: "엑셀(xlsx)" }).click();
  expect((await dl).suggestedFilename()).toBe("galaxy_coach_statistics.xlsx");
  // Only aggregates are stored (no user ids).
  const raw = await page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith("pmzip:coach-db:"))
      .map((k) => localStorage.getItem(k))
      .join(""),
  );
  expect(raw).toContain('"year_month":"2026-01"');
  expect(raw).not.toContain("000000000000000000000001");

  // Session rows went to IndexedDB with pseudonymous ids; same file again
  // is not stored twice.
  await expect(
    panel.getByText("분석 저장소에 세션을 저장했습니다"),
  ).toBeVisible();
  const storage = page.getByRole("region", { name: "분석 데이터 저장소" });
  const imports = storage.getByRole("table", { name: "저장된 가져오기" });
  await expect(imports.getByRole("row")).toHaveCount(2);
  await expect(imports.getByRole("row").nth(1)).toContainText("현재");
  const csvDl = page.waitForEvent("download");
  await imports.getByRole("button", { name: /세션 CSV/ }).click();
  const csvText = await (await (await csvDl).createReadStream()).toArray();
  const csvBody = Buffer.concat(csvText).toString("utf8");
  expect(csvBody).toMatch(/p_[0-9a-f]{20}/);
  expect(csvBody).not.toContain("000000000000000000000001");
  await panel.getByRole("button", { name: "집계" }).click();
  await expect(
    panel.getByText(/같은 파일이 이미 분석 저장소에 있어/),
  ).toBeVisible();
  await expect(imports.getByRole("row")).toHaveCount(2);
  await page.reload();
  await tab(page, "설정");
  await expect(
    page
      .getByRole("region", { name: "분석 데이터 저장소" })
      .getByRole("table", { name: "저장된 가져오기" })
      .getByRole("row"),
  ).toHaveCount(2);

  await tab(page, "성과");
  const view = page.getByRole("region", {
    name: "Galaxy Coach 이용 · DB 세션 기준",
  });
  const months = view.getByRole("table", { name: "월별 전체" });
  await expect(months.getByRole("row")).toHaveCount(3);
  await expect(months.getByRole("row").nth(1)).toContainText("2026-01");
  await expect(months.getByRole("row").nth(1)).toContainText("50.0%");
  await expect(months.getByRole("row").nth(1)).toContainText("2 / 0");
  await view.getByLabel("국가별 보기 월").selectOption("2026-01");
  await expect(
    view.getByRole("table", { name: "2026-01 국가별" }),
  ).toContainText("US");
});

test("Coach DB export: a large file (150k docs) is aggregated and saved", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const N = 150_000;
  const hex = (n: number) => n.toString(16).padStart(24, "0");
  const lines: string[] = [];
  for (let i = 0; i < N; i++)
    lines.push(
      JSON.stringify({
        _id: { $oid: hex(1_000_000 + i) },
        createdAt: { $date: "2026-02-10T00:00:00Z" },
        state: { countryCode: "KR" },
      }),
    );
  await page.goto("/");
  await tab(page, "설정");
  const panel = page.getByRole("region", {
    name: "Galaxy Coach DB 세션 가져오기",
  });
  await panel
    .getByLabel("JSON 파일 (여러 개 선택, 새 달 파일 추가 가능)")
    .setInputFiles({
      name: "voice_sessions_big.json",
      mimeType: "application/json",
      buffer: Buffer.from(lines.join("\n")),
    });
  await panel.getByRole("button", { name: "집계" }).click();
  await expect(panel.getByText(/집계했습니다/)).toBeVisible({
    timeout: 90_000,
  });
  await page.reload();
  await tab(page, "성과");
  const months = page
    .getByRole("region", { name: "Galaxy Coach 이용 · DB 세션 기준" })
    .getByRole("table", { name: "월별 전체" });
  await expect(months.getByRole("row").nth(1)).toContainText("150,000");
});

test("Coach DB export: an 80MB file with big unused fields streams through", async ({
  page,
}, info) => {
  test.skip(info.project.name !== "chromium-desktop", "one browser is enough");
  test.setTimeout(180_000);
  const N = 40_000;
  const pad = "x".repeat(2_000); // transcript-like field we never read
  const lines: string[] = [];
  for (let i = 0; i < N; i++)
    lines.push(
      JSON.stringify({
        _id: { $oid: (2_000_000 + i).toString(16).padStart(24, "0") },
        user: { $oid: "0".repeat(24) },
        createdAt: { $date: "2026-04-10T00:00:00Z" },
        status: i % 4 === 0 ? "completed" : "progress",
        transcript: pad,
        state: {
          sales_info: {
            session: `big-${i}`,
            step: "report",
            report: i % 4 === 0 ? { score: 3, body: pad } : undefined,
          },
        },
      }),
    );
  const buffer = Buffer.from(lines.join("\n"));
  expect(buffer.length).toBeGreaterThan(80_000_000);
  await page.goto("/");
  await tab(page, "설정");
  const panel = page.getByRole("region", {
    name: "Galaxy Coach DB 세션 가져오기",
  });
  const { writeFile } = await import("node:fs/promises");
  const path = info.outputPath("sales_infos_big.json");
  await writeFile(path, buffer);
  await panel
    .getByLabel("JSON 파일 (여러 개 선택, 새 달 파일 추가 가능)")
    .setInputFiles(path);
  await panel.getByRole("button", { name: "집계" }).click();
  await expect(panel.getByText(/집계했습니다/)).toBeVisible({
    timeout: 150_000,
  });
  await tab(page, "성과");
  const row = page
    .getByRole("region", { name: "Galaxy Coach 이용 · DB 세션 기준" })
    .getByRole("table", { name: "월별 전체" })
    .getByRole("row")
    .nth(1);
  await expect(row).toContainText("40,000");
  await expect(row).toContainText("25.0%");
});

test("Coach DB view says why V2 months are missing when sales_infos is not given", async ({
  page,
}) => {
  await page.goto("/");
  await tab(page, "설정");
  const panel = page.getByRole("region", {
    name: "Galaxy Coach DB 세션 가져오기",
  });
  await panel
    .getByLabel("JSON 파일 (여러 개 선택, 새 달 파일 추가 가능)")
    .setInputFiles(files.filter((f) => !f.includes("sales_infos")));
  await panel.getByRole("button", { name: "집계" }).click();
  await expect(panel.getByText(/집계했습니다/)).toBeVisible({
    timeout: 90_000,
  });
  await tab(page, "성과");
  const hint = page
    .getByRole("region", { name: "Galaxy Coach 이용 · DB 세션 기준" })
    .getByRole("note");
  await expect(hint).toContainText("V2(Sales) 세션이 0건");
  await expect(hint).toContainText("sales_infos 파일이 없었습니다");
});

test("Coach DB: an address typed into a channel box gets a plain message", async ({
  page,
}) => {
  await page.goto("/");
  await tab(page, "설정");
  const panel = page.getByRole("region", {
    name: "Galaxy Coach DB 세션 가져오기",
  });
  await panel
    .getByLabel("JSON 파일 (여러 개 선택, 새 달 파일 추가 가능)")
    .setInputFiles(files);
  await panel
    .getByLabel("테스트 채널 (제외)")
    .fill("https://example.invalid/macros/s/synthetic/exec");
  await panel.getByRole("button", { name: "집계" }).click();
  const alert = panel.getByRole("alert");
  await expect(alert).toContainText("채널 이름만 쉼표로");
  await expect(alert).not.toContainText("too_big");
});

test("Coach DB: a lone split part is flagged before and after aggregation", async ({
  page,
}) => {
  const fs = await import("node:fs/promises");
  await page.goto("/");
  await tab(page, "설정");
  const panel = page.getByRole("region", {
    name: "Galaxy Coach DB 세션 가져오기",
  });
  const named = await Promise.all(
    files.map(async (f) => ({
      name: f.includes("sales_infos")
        ? "nsp_ai.sales_infos_1.json"
        : f.replace(dir, "nsp_ai.").replace(".synthetic", ""),
      mimeType: "application/json",
      buffer: await fs.readFile(f),
    })),
  );
  await panel
    .getByLabel("JSON 파일 (여러 개 선택, 새 달 파일 추가 가능)")
    .setInputFiles(named);
  await expect(panel.getByRole("note")).toContainText(
    "sales_infos 파일이 1번 하나뿐입니다",
  );
  await panel.getByRole("button", { name: "집계" }).click();
  await expect(panel.getByText(/집계했습니다/)).toBeVisible({
    timeout: 90_000,
  });
  await tab(page, "성과");
  const view = page.getByRole("region", {
    name: "Galaxy Coach 이용 · DB 세션 기준",
  });
  await expect(view.getByRole("note").first()).toContainText(
    "2번, 3번… 조각도 함께",
  );
});
