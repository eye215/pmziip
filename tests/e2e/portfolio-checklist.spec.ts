import { test, expect, type Page } from "./base";

// Synthetic demo records only; no external request.
test.beforeEach(async ({ page }) => {
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (url.protocol === "blob:" || url.protocol === "data:")
      return route.continue();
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
  await page
    .getByRole("button", { name: "확인하고 저장", exact: true })
    .click();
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

test("auto fill: contribution from the initiative, comparison calculated for approval", async ({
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

  await tab(page, "과제");
  await page.getByRole("button", { name: "과제 추가", exact: true }).click();
  await page.getByLabel("과제 프로젝트", { exact: true }).selectOption(COACH);
  await page.getByLabel("과제 제목", { exact: true }).fill("합성 자동 과제");
  await page.getByLabel("문제", { exact: true }).fill("합성 문제");
  await page.getByLabel("개인 기여", { exact: true }).fill("합성 원인 분석");
  await page.getByLabel("업무 상태", { exact: true }).selectOption("released");
  await page.getByLabel("배포 일시", { exact: true }).fill("2026-09-01T10:00");
  await page.getByLabel("바뀐 점", { exact: true }).fill("합성 변경");
  await page.getByLabel("아쉬운 점", { exact: true }).fill("합성 회고");
  await page
    .getByRole("button", { name: "확인하고 저장", exact: true })
    .click();
  await expect(page.locator(".editor")).toHaveCount(0);

  await tab(page, "홈");
  const box = page.getByRole("region", { name: "포트폴리오 진행" });
  const row = box
    .getByRole("list", { name: "과제별 포트폴리오 진행" })
    .locator(":scope > li")
    .first();
  await expect(row).toContainText("2/4");
  await expect(box.locator(".auto-fill")).toContainText("합성 원인 분석");
  page.once("dialog", (d) => void d.accept());
  await box.getByRole("button", { name: "기여 기록 1건 자동 만들기" }).click();
  await expect(box.getByRole("status")).toContainText("1건을 만들었습니다");
  await expect(box.locator(".auto-fill")).toHaveCount(0);
  await expect(row).toContainText("3/4");

  await row.getByRole("button", { name: "전후 비교하러 가기" }).click();
  const cmp = page.getByRole("region", { name: "개편 전후 비교" });
  await expect(cmp.getByLabel("배포일")).toHaveValue("2026-09-01");
  await expect(
    cmp.getByRole("table", { name: "개편 전후 지표" }),
  ).toBeVisible();
  await cmp.getByRole("button", { name: "비교 결과 승인" }).click();
  await expect(cmp.getByText(/승인된 비교 1개/)).toBeVisible();

  await tab(page, "홈");
  await expect(
    page.getByRole("region", { name: "포트폴리오 진행" }),
  ).toContainText("완성된 사례 1개 / 과제 1개");
  await expect(page.locator(".case-next.done")).toBeVisible();
});
