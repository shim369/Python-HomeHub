// IT-SET:設定画面 SC-05(設計書 3.1・5.4・8.3)
import { expect, test } from "@playwright/test";
import { focused, openTv, press, reset } from "./helpers.js";

test.beforeEach(async ({ page, request }) => {
	await reset(request);
	await openTv(page);
});

test("IT-SET-001 黄ボタンで設定を開き、文字サイズ「大」は再読み込みしても残る", async ({ page }) => {
	await press(page, "y");
	await expect(page.locator("#screen-settings")).toBeVisible();
	expect(await focused(page)).toBe("font-standard");
	await press(page, "ArrowRight", "Enter");
	await expect(page.locator("html")).toHaveClass(/font-large/);
	await page.reload();
	await expect(page.locator("html")).toHaveClass(/font-large/);
});

test("IT-SET-002 ハイコントラスト・動きを減らす", async ({ page }) => {
	await press(page, "y", "ArrowDown", "Enter", "ArrowDown", "Enter");
	await expect(page.locator("html")).toHaveClass(/high-contrast/);
	await expect(page.locator("html")).toHaveClass(/reduce-motion/);
});

test("IT-SET-003 「スマホを接続」で6桁の PIN と URL と残り時間を出す", async ({ page }) => {
	await press(page, "y", "ArrowDown", "ArrowDown", "ArrowDown", "Enter");
	await expect(page.locator(".pin__code")).toHaveText(/^\d \d \d \d \d \d$/);
	await expect(page.locator(".pin__url")).toHaveText(/^http:\/\/.+\/remote\/$/);
	await expect(page.locator(".pin__rest")).toContainText("残り 4:5");
});

test("IT-SET-004 緑ボタンでホームに戻る", async ({ page }) => {
	await press(page, "y", "g");
	await expect(page.locator("#screen-settings")).toBeHidden();
	expect(await focused(page)).toBe("light-living");
});
