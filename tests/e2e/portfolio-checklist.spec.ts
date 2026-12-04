import { test, expect, type Page } from "./base";

// Synthetic demo records only; no external request.
test.beforeEach(async ({ page }) => {
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (!["127.0.0.1", "localhost"].includes(url.hostname))
      throw new Error("Unexpected external request: " + url.origin);
    await route.continue();
  });
});

async function home(page: Page) {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Demo Coach", exact: true }),
  ).toBeVisible();
  return page.getByRole("region", { name: "포트폴리오 진행" });
}

const COACH = "00000000-0000-4000-8000-000000000003";

async function tab(page: Page, name: string) {
  await page
    .getByRole("navigation", { name: "워크스페이스 메뉴" })
    .getByRole("button", { name, exact: true })
    .click();
}

test("home checklist leads from empty to the next step of an initiative", async ({
  page,
}) => {
  let box = await home(page);
  await expect(box).toContainText("완성된 사례 0개 / 과제 0개");
  await box.getByRole("button", { name: "과제 탭으로" }).click();
  await expect(
    page.getByRole("button", { name: "과제 추가", exact: true }),
  ).toBeVisible();

  await page.getByRole("button", { name: "과제 추가", exact: true }).click();
  await page.getByLabel("과제 프로젝트", { exact: true }).selectOption(COACH);
  await page.getByLabel("과제 제목", { exact: true }).fill("합성 체크 과제");
  await page.getByRole("button", { name: "확인하고 저장", exact: true }).click();
  await expect(page.locator(".editor")).toHaveCount(0);

  await tab(page, "홈");
  box = page.getByRole("region", { name: "포트폴리오 진행" });
  await expect(box).toContainText("완성된 사례 0개 / 과제 1개");
  const row = box
    .getByRole("list", { name: "과제별 포트폴리오 진행" })
    .locator(":scope > li")
    .first();
  await expect(row).toContainText("합성 체크 과제");
  await expect(row.locator(".case-steps li")).toHaveCount(4);
  await expect(row).toContainText("0/4");
  await expect(row).toContainText("다음:");

  const [sw, cw] = await page.evaluate(() => [
    document.documentElement.scrollWidth,
    document.documentElement.clientWidth,
  ]);
  expect(sw).toBeLessThanOrEqual(cw);

  await row.getByRole("button", { name: "과제 기록 채우기" }).click();
  await expect(page.getByLabel("과제 제목", { exact: true })).toHaveValue(
    "합성 체크 과제",
  );
});

test("portfolio document button opens the report panel", async ({ page }) => {
  const box = await home(page);
  await box.getByRole("button", { name: "포트폴리오 문서 만들기" }).click();
  await expect(page.locator("#perf-report")).toBeVisible();
});
