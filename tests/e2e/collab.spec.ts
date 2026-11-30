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
});
