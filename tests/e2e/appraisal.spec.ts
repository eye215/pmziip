import { test, expect, type Page } from "./base";

// Synthetic records only; no external request.
const COACH = "00000000-0000-4000-8000-000000000003";
const KEY =
  "pmzip:appraisal:v1:00000000-0000-4000-8000-000000000010:00000000-0000-4000-8000-000000000001";

test.beforeEach(async ({ page }) => {
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (!["127.0.0.1", "localhost"].includes(url.hostname))
      throw new Error("Unexpected external request: " + url.origin);
    await route.continue();
  });
});
async function tab(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "워크스페이스 메뉴" })
    .getByRole("button", { name, exact: true })
    .click();
}

test("appraisal items link evidence, flag unsupported comments and finalize", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Demo Coach", exact: true }),
  ).toBeVisible();
  await tab(page, "과제");
  await page.getByRole("button", { name: "과제 추가", exact: true }).click();
  await page.getByLabel("과제 프로젝트", { exact: true }).selectOption(COACH);
  await page
    .getByLabel("과제 제목", { exact: true })
    .fill("합성 평가 근거 과제");
  await page
    .getByRole("button", { name: "확인하고 저장", exact: true })
    .click();
  await expect(page.locator(".editor")).toHaveCount(0);

  await tab(page, "성과");
  const box = page.locator("#perf-appraisal");
  await box
    .getByLabel("양식 항목 붙여넣기")
    .fill("업무 성과:\n1. 합성 목표 달성 | 결과 근거\n역량:\n- 합성 협업");
  await box.getByRole("button", { name: "붙여넣은 항목으로 만들기" }).click();
  await expect(box.getByRole("status")).toContainText("항목 2개");
  const items = box
    .getByRole("list", { name: "평가 항목" })
    .locator(":scope > li");
  await expect(items).toHaveCount(2);
  await expect(items.first()).toContainText("합성 목표 달성");
  await expect(items.first()).toContainText("기준: 결과 근거");

  await box.getByLabel("양식 이름").fill("합성 하반기 평가");
  // A comment with no evidence is flagged.
  await box.getByLabel("항목 2 내 코멘트 (직접 작성)").fill("합성 코멘트 B");
  await expect(items.nth(1)).toContainText("근거 없는 코멘트");
  await expect(box.locator(".appraisal-coverage")).toContainText(
    "근거 없는 코멘트 1개",
  );

  await items.first().getByText("근거 연결 (0)").click();
  await items.first().getByLabel("합성 평가 근거 과제").check();
  await box.getByLabel("항목 1 내 코멘트 (직접 작성)").fill("합성 코멘트 A");
  await expect(
    items.first().getByRole("list", { name: "항목 1 근거" }),
  ).toContainText("합성 평가 근거 과제");
  await expect(box.locator(".appraisal-coverage")).toContainText(
    "근거 연결 1/2 · 코멘트 작성 2/2",
  );

  await box.getByRole("button", { name: "양식 저장" }).click();
  await expect(box.getByRole("status")).toHaveText("저장했습니다.");

  const dl = page.waitForEvent("download");
  await box.getByRole("button", { name: "초안 내려받기 (.md)" }).click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(
    /^pmzip-appraisal-\d{4}-01-01_\d{4}-12-31-draft\.md$/,
  );

  await box.getByRole("button", { name: "이 내용으로 확정" }).click();
  await expect(box.getByRole("status")).toContainText("v1로 확정");
  await box.getByRole("button", { name: "이 내용으로 확정" }).click();
  await expect(box.getByRole("alert")).toContainText("이미 같은 내용");
  await expect(
    box.getByRole("list", { name: "인사평가 확정본" }),
  ).toContainText("합성 하반기 평가 v1");

  const stored = await page.evaluate(
    (k) => JSON.parse(localStorage.getItem(k)!),
    KEY,
  );
  expect(stored.forms[0].items[1].comment).toBe("합성 코멘트 B");
  expect(stored.finals[0].markdown).toContain("- 과제: 합성 평가 근거 과제");
  expect(stored.finals[0].markdown).toContain("자동 생성하지 않았습니다");

  await page.reload();
  await tab(page, "성과");
  await expect(
    page.locator("#perf-appraisal").getByLabel("양식 이름"),
  ).toHaveValue("합성 하반기 평가");
  const [sw, cw] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(sw).toBeLessThanOrEqual(cw);
});
