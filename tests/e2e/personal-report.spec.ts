import { test, expect } from "@playwright/test";

// Synthetic workspace only.
test.beforeEach(async ({ page }) => {
  await page.route("**/*", async (route) => {
    const url = new URL(route.request().url());
    if (!["127.0.0.1", "localhost"].includes(url.hostname))
      return route.abort();
    return route.continue();
  });
});

test("personal report: preview, finalize as immutable version, .md", async ({
  page,
}) => {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "워크스페이스 메뉴" })
    .getByRole("button", { name: "성과", exact: true })
    .click();
  const panel = page.getByRole("region", { name: "개인 성과 리포트" });
  await panel
    .getByLabel("리포트 종류")
    .selectOption({ label: "연봉협상용 성과 요약" });
  await panel.getByLabel("기간").selectOption({ label: "올해" });
  const preview = panel.getByRole("article", { name: "리포트 미리보기(초안)" });
  await expect(preview).toContainText("핵심 성과 요약");
  await expect(preview).toContainText("이용량을 재무 성과로 환산하지 않습니다");
  await expect(preview).toContainText(
    "관찰값이며 개선 때문이라고 단정하지 않습니다",
  );

  await panel.getByRole("button", { name: "이 내용으로 확정" }).click();
  await expect(panel.getByRole("status")).toContainText("v1로 확정했습니다");
  await panel.getByRole("button", { name: "이 내용으로 확정" }).click();
  await expect(panel.getByRole("alert")).toContainText(
    "이미 같은 내용으로 확정했습니다(v1)",
  );

  const item = panel.getByRole("listitem").filter({ hasText: "v1" });
  await expect(item).toContainText("연봉협상용 성과 요약");
  await item.getByRole("button", { name: "보기" }).click();
  const snap = panel.getByRole("article", { name: "확정본 v1" });
  await expect(snap).toContainText("해시");
  await expect(snap).toContainText("이용량을 재무 성과로 환산하지 않습니다");
  const dl = page.waitForEvent("download");
  await item.getByRole("button", { name: ".md" }).click();
  expect((await dl).suggestedFilename()).toMatch(
    /^pmzip-report-salary-.*-v1\.md$/,
  );

  // Survives a reload (stored locally, part of the sync bundle).
  await page.reload();
  await page
    .getByRole("navigation", { name: "워크스페이스 메뉴" })
    .getByRole("button", { name: "성과", exact: true })
    .click();
  await expect(
    page
      .getByRole("region", { name: "개인 성과 리포트" })
      .getByRole("listitem")
      .filter({ hasText: "v1" }),
  ).toBeVisible();
});

test("portfolio hides client and project names", async ({ page }) => {
  await page.goto("/");
  await page
    .getByRole("navigation", { name: "워크스페이스 메뉴" })
    .getByRole("button", { name: "성과", exact: true })
    .click();
  const panel = page.getByRole("region", { name: "개인 성과 리포트" });
  await panel
    .getByLabel("리포트 종류")
    .selectOption({ label: "이직용 포트폴리오" });
  const preview = panel.getByRole("article", { name: "리포트 미리보기(초안)" });
  await expect(preview).toContainText("미수집");
  await expect(preview).not.toContainText("고객사 업무 0건");
  const projectNames = await panel
    .getByLabel("프로젝트")
    .locator("option")
    .allTextContents();
  for (const n of projectNames.filter((x) => x !== "전체"))
    await expect(preview).not.toContainText(n);
});
