import { test, expect, type Page } from "@playwright/test";

// Synthetic files only; no external requests.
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
const files = ["voice_sessions", "stage_infos", "sales_infos", "users"].map(
  (n) => `tests/fixtures/coach-db/${n}.synthetic.json`,
);

test("data sources: connected source appears, change is flagged, manual entry deduplicated", async ({
  page,
}) => {
  await page.goto("/");
  await tab(page, "설정");
  const panel = page.getByRole("region", { name: "데이터 소스" });
  await expect(panel).toContainText(
    "아직 연결되거나 등록된 데이터 소스가 없습니다",
  );

  const coach = page.getByRole("region", {
    name: "Galaxy Coach DB 세션 가져오기",
  });
  await coach
    .getByLabel("JSON 파일 (여러 개 선택, 새 달 파일 추가 가능)")
    .setInputFiles(files);
  await coach.getByRole("button", { name: "집계" }).click();
  await expect(coach.getByText(/집계했습니다/)).toBeVisible();

  const card = panel
    .getByRole("listitem")
    .filter({ hasText: "Galaxy Coach DB 세션" });
  await expect(card).toContainText("새로 연결");
  await expect(card).toContainText("2026-01 ~ 2026-09");
  await expect(card).toContainText("UTC");
  await card.getByRole("button", { name: "확인함" }).click();
  await expect(card).not.toContainText("새로 연결");

  // Same files with another time zone → different content → flagged.
  await coach.getByLabel("월 기준 시간대").selectOption("Asia/Seoul");
  await coach.getByRole("button", { name: "집계" }).click();
  await expect(card).toContainText("데이터 바뀜");

  // Conditions can be noted by the user.
  await card.getByRole("button", { name: "조건 수정" }).click();
  await card.getByLabel("테스트 계정 제외").selectOption("yes");
  await card.getByRole("button", { name: "조건 저장" }).click();
  await expect(card.locator("dd").filter({ hasText: /^예$/ })).toHaveCount(1);

  // Manual source; the same one twice is refused.
  for (let i = 0; i < 2; i++) {
    await panel.getByRole("button", { name: "데이터 소스 직접 등록" }).click();
    await panel.getByLabel("데이터 소스명").fill("합성 GA4 내보내기");
    await panel.getByLabel("데이터 유형").selectOption("ga4_file");
    await panel.getByLabel("조회 시작").fill("2026-01-01");
    await panel.getByLabel("조회 끝").fill("2026-10-31");
    await panel.getByRole("button", { name: "등록", exact: true }).click();
  }
  await expect(panel.getByRole("alert")).toContainText(
    "같은 데이터 소스가 이미 있습니다",
  );
  await page.reload();
  await tab(page, "설정");
  await expect(
    page
      .getByRole("region", { name: "데이터 소스" })
      .getByRole("listitem")
      .filter({ hasText: "합성 GA4 내보내기" }),
  ).toHaveCount(1);
});
