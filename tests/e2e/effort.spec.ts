import { test, expect, type Page } from "./base";

// Synthetic values only; no external request.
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

test("M/M entries keep confirmed and estimate apart and divide results", async ({
  page,
}) => {
  await page.goto("/");
  await tab(page, "성과");
  const box = page.locator("#perf-effort");
  await expect(box.getByLabel("끝 월")).toHaveValue("2026-11");
  const add = async (role: string, mm: string, kind = "확정") => {
    await box.getByLabel("역할", { exact: true }).selectOption({ label: role });
    await box.getByLabel("M/M", { exact: true }).fill(mm);
    await box.getByLabel("구분", { exact: true }).selectOption({ label: kind });
    await box.getByRole("button", { name: "M/M 추가" }).click();
  };
  await add("기획", "0.5");
  await expect(box.getByRole("status")).toHaveText("M/M을 추가했습니다.");
  await add("개발", "2");
  await add("기획", "3", "예상");
  // Same month, role and kind is refused.
  await add("기획", "1");
  await expect(box.getByRole("alert")).toContainText("이미 있습니다(0.5)");
  await box.getByLabel("M/M", { exact: true }).fill("0");
  await box.getByRole("button", { name: "M/M 추가" }).click();
  await expect(box.getByRole("alert")).toContainText("0보다 커야");

  const total = box.getByLabel("M/M 합계");
  await expect(total).toContainText("확정 M/M2.5");
  await expect(total).toContainText("예상 M/M (참고)3");
  await expect(box).toContainText("확정 M/M이 없는 달 10개");
  await expect(
    box.getByRole("table", { name: "역할별 M/M" }).getByRole("row").nth(1),
  ).toContainText("기획0.53");
  await expect(
    box.getByRole("table", { name: "M/M당 결과" }).getByRole("row").nth(1),
  ).toContainText("배포한 과제");

  await box.getByRole("button", { name: "2026-11 개발 고치기" }).click();
  await box.getByLabel("M/M", { exact: true }).fill("1.5");
  await box.getByRole("button", { name: "고친 내용 저장" }).click();
  await expect(total).toContainText("확정 M/M2");
  page.once("dialog", (d) => void d.accept());
  await box
    .getByRole("button", { name: "2026-11 기획 지우기" })
    .first()
    .click();
  await expect(
    box.getByRole("table", { name: "M/M 기록" }).getByRole("row"),
  ).toHaveCount(3);

  await page.reload();
  await tab(page, "성과");
  await expect(
    page
      .locator("#perf-effort")
      .getByRole("table", { name: "M/M 기록" })
      .getByRole("row"),
  ).toHaveCount(3);
  const [sw, cw] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(sw).toBeLessThanOrEqual(cw);
});
