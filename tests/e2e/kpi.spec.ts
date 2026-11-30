import { test, expect, type Page } from "@playwright/test";

// Synthetic Coach DB files; numbers checked by hand.
test.beforeEach(async ({ page }) => {
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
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

test("KPI: growth and quality from stored sessions, approved result kept", async ({
  page,
}) => {
  await page.goto("/");
  await tab(page, "설정");
  const coach = page.getByRole("region", {
    name: "Galaxy Coach DB 세션 가져오기",
  });
  await coach
    .getByLabel("JSON 파일 (여러 개 선택, 새 달 파일 추가 가능)")
    .setInputFiles(
      ["voice_sessions", "stage_infos", "sales_infos", "users"].map(
        (n) => `tests/fixtures/coach-db/${n}.synthetic.json`,
      ),
    );
  await coach.getByRole("button", { name: "집계" }).click();
  await expect(
    coach.getByText("분석 저장소에 세션을 저장했습니다"),
  ).toBeVisible();

  await tab(page, "성과");
  const kpi = page.getByRole("region", { name: "KPI 분석 · 성장과 품질" });
  await kpi.getByLabel("시작일").fill("2026-01-01");
  await kpi.getByLabel("끝일").fill("2026-01-31");
  await kpi.getByLabel("기준 시간대").selectOption("UTC");
  await kpi
    .getByRole("group", { name: "구간 단위" })
    .getByRole("button", { name: "월별" })
    .click();
  await kpi.getByRole("button", { name: "계산" }).click();
  const growth = kpi.getByRole("definition").first();
  await expect(growth).toHaveText("2"); // users a, b in January
  await expect(kpi).toContainText("관측 범위 밖 → 성장률 N/A");
  const quality = kpi.getByLabel("품질 요약");
  await expect(quality).toContainText("2 / 1 / 1");
  await expect(quality).toContainText("50.0%");
  await expect(quality).toContainText("실제 완료 시각 없음");
  await kpi
    .getByRole("group", { name: "차원" })
    .getByRole("button", { name: "국가별" })
    .click();
  await expect(kpi.getByRole("table", { name: "국가별 완료율" })).toContainText(
    "US",
  );
  // Retention: Jan cohort (a, b) next seen in September → D-N 0%, cohort row.
  const ret = kpi.getByRole("region", { name: "재이용·리텐션" });
  await expect(
    ret.getByRole("table", { name: "D-N 리텐션" }).getByRole("row").nth(1),
  ).toContainText("0.0%");
  const cohort = ret.getByRole("table", { name: "월별 신규 코호트 리텐션" });
  await expect(cohort.getByRole("row").nth(1)).toContainText("2026-01");
  await expect(cohort.getByRole("row").nth(1)).toContainText("100%");
  await kpi.getByRole("button", { name: "이 결과 승인" }).click();
  await expect(kpi.getByText("승인했습니다")).toBeVisible();
  await page.reload();
  await tab(page, "성과");
  await expect(
    page
      .getByRole("region", { name: "KPI 분석 · 성장과 품질" })
      .getByText(/승인된 KPI 결과 1개/),
  ).toBeVisible();
});

test("before/after: short observation is reported as not comparable", async ({
  page,
}) => {
  await page.goto("/");
  await tab(page, "설정");
  const coach = page.getByRole("region", {
    name: "Galaxy Coach DB 세션 가져오기",
  });
  await coach
    .getByLabel("JSON 파일 (여러 개 선택, 새 달 파일 추가 가능)")
    .setInputFiles(
      ["voice_sessions", "stage_infos", "sales_infos", "users"].map(
        (n) => `tests/fixtures/coach-db/${n}.synthetic.json`,
      ),
    );
  await coach.getByRole("button", { name: "집계" }).click();
  await expect(
    coach.getByText("분석 저장소에 세션을 저장했습니다"),
  ).toBeVisible();
  await tab(page, "성과");
  const cmp = page.getByRole("region", { name: "개편 전후 비교" });
  await cmp.getByLabel("배포일").fill("2026-09-01");
  await cmp.getByLabel("기준 시간대").selectOption("UTC");
  await cmp.getByRole("button", { name: "비교" }).click();
  const alert = cmp.getByRole("alert");
  await expect(alert).toContainText("비교 불가");
  await expect(alert).toContainText("개편 후 기간");
  // V1 before (none in Aug) vs V2 after: no numbers are compared.
  await expect(
    cmp.getByRole("table", { name: "개편 전후 지표" }).getByRole("row").nth(1),
  ).toContainText("N/A");
  await cmp.getByRole("button", { name: "비교 결과 승인" }).click();
  await expect(cmp.getByText(/승인된 비교 1개/)).toBeVisible();
});
