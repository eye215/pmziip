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

async function addSource(page: Page, title: string, raw: string, at: string) {
  await tab(page, "수집함");
  await page.getByRole("button", { name: "원문 등록", exact: true }).click();
  await page.getByLabel("원문 제목", { exact: true }).fill(title);
  await page.getByLabel("원문 내용", { exact: true }).fill(raw);
  await page.getByLabel("수집 일시", { exact: true }).fill(at);
  await page
    .getByRole("button", { name: "확인하고 저장", exact: true })
    .click();
  await expect(page.locator(".editor")).toHaveCount(0);
}

test("initiative fields are drafted from linked originals and confirmed on save", async ({
  page,
}) => {
  await page.goto("/");
  await expect(
    page.getByRole("heading", { name: "Demo Coach", exact: true }),
  ).toBeVisible();
  await addSource(
    page,
    "합성 요청 메일",
    "결제 화면에서 오류가 발생합니다. 버튼 위치 변경을 요청드립니다.",
    "2026-08-03T10:00",
  );
  await addSource(
    page,
    "합성 배포 공지",
    "9/9 운영에 배포 완료했습니다. 버튼을 상단으로 이동했습니다.",
    "2026-09-10T17:30",
  );
  await addSource(
    page,
    "합성 배포 후 문의",
    "배포 후 일부 화면에서 오류가 납니다.",
    "2026-09-20T11:00",
  );

  await tab(page, "과제");
  await page.getByRole("button", { name: "과제 추가", exact: true }).click();
  await page.getByLabel("과제 프로젝트", { exact: true }).selectOption(COACH);
  await page.getByLabel("과제 제목", { exact: true }).fill("합성 초안 과제");
  await expect(page.locator(".auto-hint")).toBeVisible();
  for (const t of ["합성 요청 메일", "합성 배포 공지", "합성 배포 후 문의"])
    await page.getByRole("checkbox", { name: t, exact: true }).check();
  await page.getByLabel("개인 기여", { exact: true }).fill("내가 쓴 기여");
  await page.getByRole("button", { name: "원문에서 초안 채우기" }).click();
  const filled = page.getByRole("list", { name: "채운 초안" });
  await expect(filled).toContainText("배포 일시 ← 합성 배포 공지");
  // A field already written is kept as is.
  await expect(filled).not.toContainText("개인 기여");
  await expect(page.getByLabel("개인 기여", { exact: true })).toHaveValue(
    "내가 쓴 기여",
  );
  await expect(page.getByLabel("문제", { exact: true })).toHaveValue(
    /결제 화면에서 오류/,
  );
  await expect(page.getByLabel("배포 일시", { exact: true })).toHaveValue(
    "2026-09-09T00:00",
  );
  await expect(page.getByLabel("업무 상태", { exact: true })).toHaveValue(
    "released",
  );
  await expect(page.getByLabel("바뀐 점", { exact: true })).toHaveValue(
    /상단으로 이동했습니다/,
  );
  await expect(page.getByLabel("아쉬운 점", { exact: true })).toHaveValue(
    /배포 후 일부 화면에서 오류/,
  );
  await page
    .getByRole("button", { name: "확인하고 저장", exact: true })
    .click();
  await expect(page.locator(".editor")).toHaveCount(0);

  await tab(page, "홈");
  const row = page
    .getByRole("list", { name: "과제별 포트폴리오 진행" })
    .locator(":scope > li")
    .first();
  await expect(row).toContainText("합성 초안 과제");
  await expect(row).toContainText("2/4");
});

test("case book opens from home, hides names and passes the share check", async ({
  page,
}) => {
  await page.goto("/");
  await tab(page, "과제");
  await page.getByRole("button", { name: "과제 추가", exact: true }).click();
  await page.getByLabel("과제 프로젝트", { exact: true }).selectOption(COACH);
  await page.getByLabel("과제 제목", { exact: true }).fill("합성앱 버튼 개선");
  await page
    .getByLabel("문제", { exact: true })
    .fill("(주)가상상사 요청: demo coach 화면 버튼이 안 보임, 010-1234-5678");
  await page.getByLabel("개인 기여", { exact: true }).fill("원인 분석");
  await page.getByLabel("업무 상태", { exact: true }).selectOption("released");
  await page.getByLabel("배포 일시", { exact: true }).fill("2026-09-01T10:00");
  await page.getByLabel("바뀐 점", { exact: true }).fill("버튼 이동");
  await page
    .getByRole("button", { name: "확인하고 저장", exact: true })
    .click();
  await expect(page.locator(".editor")).toHaveCount(0);

  await tab(page, "홈");
  await page.getByRole("button", { name: "포트폴리오 문서 만들기" }).click();
  const panel = page.locator("#perf-report");
  await expect(panel.getByLabel("리포트 종류")).toHaveValue("case_book");
  const preview = panel.getByRole("article", { name: "리포트 미리보기(초안)" });
  await expect(preview).toContainText("사례 1. 합성앱 버튼 개선");
  await expect(preview).toContainText("[회사명] 요청");
  await expect(preview).toContainText("[전화번호 제외]");
  await expect(preview).toContainText("결과: 미수집");

  const check = panel.getByRole("group", { name: "공유 전 점검" });
  await expect(check).toContainText("가려지지 않은 것 1개");
  await expect(check).toContainText("가릴 이름: demo coach");

  await panel.getByText(/^가릴 단어 \(/).click();
  await panel
    .getByLabel("가릴 단어 목록")
    .fill("demo coach = 학습 서비스\n합성앱");
  await panel.getByRole("button", { name: "가릴 단어 저장" }).click();
  await expect(preview).toContainText("사례 1. ○○ 버튼 개선");
  await expect(preview).toContainText("학습 서비스 화면");
  await expect(check).toContainText("공유 전 점검: 통과");

  const dl = page.waitForEvent("download");
  await panel
    .getByRole("button", { name: "초안 웹 페이지(.html) 받기" })
    .click();
  const file = await dl;
  expect(file.suggestedFilename()).toMatch(
    /^pmzip-report-case_book-2026-01_2026-12-draft\.html$/,
  );
  const fs = await import("node:fs/promises");
  const html = await fs.readFile((await file.path())!, "utf8");
  expect(html).toContain("<h2>사례 1. ○○ 버튼 개선</h2>");
  expect(html).not.toContain("가상상사");
});
