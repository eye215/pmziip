import { test, expect, type Page } from "@playwright/test";

// Synthetic messages only.
test.beforeEach(async ({ page }) => {
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (!["127.0.0.1", "localhost"].includes(url.hostname))
      return route.abort();
    return route.continue();
  });
});
async function paste(page: Page, title: string, text: string) {
  const intake = page.getByRole("region", { name: "요구사항 수집" });
  if (!(await intake.isVisible()))
    await page.getByRole("button", { name: "빠른 수집", exact: true }).click();
  await intake
    .getByLabel("어디서 온 내용인가요")
    .selectOption({ label: "메일" });
  await intake.getByLabel("원문 제목 (선택)").fill(title);
  await intake.getByLabel("붙여넣을 내용").fill(text);
  await intake.getByRole("button", { name: "요구사항 후보 찾기" }).click();
  await intake.getByRole("button", { name: /수집함에 등록/ }).click();
  await expect(intake.getByRole("status").last()).toContainText("등록했습니다");
}

test("collaboration: drafts with evidence, repeated mails → one work item, confirm", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "워크스페이스 메뉴" })
    .getByRole("button", { name: "수집함", exact: true })
    .click();
  await paste(
    page,
    "[합성] 국가별 필터 요청",
    "리포트에 국가별 필터를 추가해 주세요.\n다음 주까지 가능할까요?",
  );
  await paste(
    page,
    "RE: [합성] 국가별 필터 요청",
    "지난 개선 덕분에 현장 반응이 좋았습니다. 필터도 기대합니다.",
  );
  const panel = page.getByRole("region", { name: "고객사 협업 분류" });
  await expect(panel).toContainText("원문 2건 · 업무 1건 · 검토 대기 2건");
  const item = panel.getByRole("article", {
    name: "[합성] 국가별 필터 요청 업무 건",
  });
  await expect(item).toContainText("원문 2건 → 업무 1건");
  await expect(item).toContainText("고객사 직접 업무 요청");
  await expect(item).toContainText("리포트에 국가별 필터를 추가해 주세요.");
  await expect(item).toContainText("긍정적 평가·감사");
  await item.getByRole("button", { name: "검토" }).first().click();
  await item.getByLabel("상대 담당 역할 (이름 말고)").fill("고객사 교육 PM");
  await item.getByRole("button", { name: "확정" }).click();
  await expect(panel.getByRole("status")).toContainText("유형을 확정했습니다");
  await expect(panel).toContainText("검토 대기 1건");
  await panel
    .getByRole("group", { name: "검토 상태" })
    .getByRole("button", { name: "확정" })
    .click();
  await expect(panel.getByRole("article")).toHaveCount(1);
  await expect(panel).toContainText("담당 역할: 고객사 교육 PM");

  // 성과: collaboration KPIs count work items and confirmed types only.
  await page
    .getByRole("navigation", { name: "워크스페이스 메뉴" })
    .getByRole("button", { name: "성과", exact: true })
    .click();
  const kpi = page.getByRole("region", { name: "고객사 협업 지표" });
  const year = new Date().getUTCFullYear();
  await kpi.getByLabel("시작 월").fill(`${year - 1}-01`);
  const total = kpi
    .getByRole("table", { name: "월별 협업 지표" })
    .getByRole("row")
    .last();
  await expect(total).toContainText("합계");
  const cells = total.getByRole("cell");
  await expect(cells.nth(1)).toHaveText("2"); // mails
  await expect(cells.nth(2)).toHaveText("1"); // work items
  await expect(cells.nth(3)).toHaveText("1"); // direct requests (confirmed)
  await expect(cells.nth(10)).toHaveText("0"); // positive: second mail not confirmed
  await expect(kpi).toContainText("고객사 교육 PM");

  // Personal contribution: needs my role; warns about missing co-contributors.
  const contrib = page.getByRole("region", { name: "개인 기여 기록" });
  await contrib.getByRole("button", { name: "기여 기록 추가" }).click();
  await expect(contrib.getByRole("alert")).toContainText("기여 유형");
  await contrib.getByLabel("데이터 분석").check();
  await contrib.getByLabel("고객사 협의").check();
  await contrib
    .getByLabel("내 역할 (내가 한 일)")
    .fill("국가별 필터 요구 정리와 우선순위 협의");
  await contrib.getByRole("button", { name: "기여 기록 추가" }).click();
  await expect(contrib.getByRole("status")).toContainText(
    "기여 기록을 추가했습니다",
  );
  const record = contrib
    .getByRole("list", { name: "기여 기록 목록" })
    .getByRole("listitem");
  await expect(record).toContainText("국가별 필터 요구 정리와 우선순위 협의");
  await expect(record).toContainText("공동 기여자가 비어 있습니다");
});
