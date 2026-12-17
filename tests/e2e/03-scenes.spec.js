// IT-SCN:シーンと確認ダイアログ SC-03・SC-06(設計書 3.1・4.1・4.2 の6)
import { expect, test } from "@playwright/test";
import { focused, openTv, press, reset } from "./helpers.js";

test.beforeEach(async ({ page, request }) => {
	await reset(request);
	await openTv(page);
});

test("IT-SCN-001 赤ボタンで「おやすみ」の確認を出す。初期フォーカスは「いいえ」で、閉じると元の要素に戻る", async ({ page }) => {
	await press(page, "r");
	await expect(page.locator("#dialog")).toBeVisible();
	await expect(page.locator(".dialog__title")).toHaveText("「おやすみ」を実行しますか");
	await expect(page.locator(".dialog__lines li")).toHaveCount(2);
	expect(await focused(page)).toBe("いいえ");
	await press(page, "ArrowDown", "ArrowRight"); // ダイアログの外へは出ない
	expect(await focused(page)).toBe("いいえ");
	await press(page, "Enter");
	await expect(page.locator("#dialog")).toBeHidden();
	expect(await focused(page)).toBe("light-living");
});

test("IT-SCN-002 「はい」で実行し、トーストで知らせる", async ({ page, request }) => {
	await request.patch("/api/v1/devices/light-living/state", { data: { power: true } });
	await press(page, "r", "ArrowLeft", "Enter");
	await expect(page.locator("#toast")).toHaveText("「おやすみ」を実行しました");
	await expect.poll(async () => (await (await request.get("/api/v1/devices/light-living")).json()).state.power).toBe(false);
});

test("IT-SCN-003 青ボタンは「外出」", async ({ page }) => {
	await press(page, "b");
	await expect(page.locator(".dialog__title")).toHaveText("「外出」を実行しますか");
});

test("IT-SCN-004 カーテンが動作中なら、シーンは 409 で「寝室のカーテンが動作中です」", async ({ page, request }) => {
	await request.patch("/api/v1/devices/curtain-bedroom/state", { data: { position: 50 } });
	await press(page, "r", "ArrowLeft", "Enter");
	await expect(page.locator("#toast")).toContainText("寝室のカーテンが動作中です");
});

test("IT-SCN-005 「すべて」でシーン画面を開き、決定で確認ダイアログを出す", async ({ page }) => {
	await press(page, "ArrowDown", "ArrowRight", "ArrowRight", "ArrowRight", "Enter");
	await expect(page.locator("#screen-scenes")).toBeVisible();
	await expect(page.locator("#screen-scenes .list-item")).toHaveCount(3);
	expect(await focused(page)).toBe("good-night");
	await press(page, "ArrowDown", "ArrowDown", "Enter");
	await expect(page.locator(".dialog__title")).toHaveText("「映画モード」を実行しますか");
	await press(page, "Escape");
	expect(await focused(page)).toBe("movie");
});
