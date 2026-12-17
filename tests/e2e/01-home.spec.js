// IT-HOME:ホーム画面のフォーカス移動(設計書 4.2・4.3)。テスト仕様書 docs/test/integration-test-spec.md
import { expect, test } from "@playwright/test";
import { focused, openTv, press, reset } from "./helpers.js";

test.beforeEach(async ({ page, request }) => {
	await reset(request);
	await openTv(page);
});

test("IT-HOME-001 開いた直後は家電カードの左端にフォーカスがある", async ({ page }) => {
	expect(await focused(page)).toBe("light-living");
});

test("IT-HOME-002 家電カードから↑で、部屋タブの選択中の部屋に移る", async ({ page }) => {
	await press(page, "ArrowUp");
	expect(await focused(page)).toBe("tab:all");
});

test("IT-HOME-003 部屋タブから↑で通知・設定ボタンに移り、右端では動かない", async ({ page }) => {
	await press(page, "ArrowUp", "ArrowUp");
	expect(await focused(page)).toBe("通知");
	await press(page, "ArrowRight", "ArrowRight");
	expect(await focused(page)).toBe("設定");
});

test("IT-HOME-004 通知ボタンから↓で、最後に選んでいた部屋タブに戻る", async ({ page }) => {
	await press(page, "ArrowUp", "ArrowRight", "ArrowRight", "ArrowUp");
	expect(await focused(page)).toBe("通知");
	await press(page, "ArrowDown");
	expect(await focused(page)).toBe("tab:bedroom");
});

test("IT-HOME-005 部屋タブの決定で、下のカードがその部屋の家電に切り替わる", async ({ page }) => {
	await press(page, "ArrowUp", "ArrowRight", "Enter");
	await expect(page.locator("#device-cards .card:not([hidden])")).toHaveCount(3);
	await press(page, "ArrowDown");
	expect(await focused(page)).toBe("light-living");
});

test("IT-HOME-006 家電カードから↓で、シーンの左端(おやすみ)に移る", async ({ page }) => {
	await press(page, "ArrowDown");
	expect(await focused(page)).toBe("scene:good-night");
});

test("IT-HOME-007 シーンから↑で、家電カードの最後に選んでいた要素に戻る", async ({ page }) => {
	await press(page, "ArrowRight", "ArrowDown", "ArrowRight", "ArrowUp");
	expect(await focused(page)).toBe("ac-living");
});

test("IT-HOME-008 選んだカードだけが横に広がり、シーンに移っても広がったまま(3.3)", async ({ page }) => {
	await press(page, "ArrowRight", "ArrowDown");
	await page.waitForTimeout(600); // 広がり終わるまで
	const widths = await page.locator("#device-cards .card").evaluateAll((list) => list.map((c) => Math.round(c.offsetWidth)));
	expect(widths[1]).toBeGreaterThan(widths[0] * 2);
	expect(new Set([widths[0], widths[2], widths[3]]).size).toBe(1);
});

test("IT-HOME-009 端では動かない(家電カードの←→、シーンの↓・←→、通知・設定の↑)", async ({ page }) => {
	await press(page, "ArrowLeft");
	expect(await focused(page)).toBe("light-living");
	await press(page, "ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight");
	expect(await focused(page)).toBe("doorbell-living");
	await press(page, "ArrowDown", "ArrowDown", "ArrowLeft");
	expect(await focused(page)).toBe("scene:good-night");
	await press(page, "ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight");
	expect(await focused(page)).toBe("scene:all");
	await press(page, "ArrowUp", "ArrowUp", "ArrowUp", "ArrowUp");
	expect(await focused(page)).toBe("通知");
});

test("IT-HOME-010 家電操作画面から戻ると、移る前のカードにフォーカスが戻る(4.2 の5)", async ({ page }) => {
	await press(page, "ArrowRight", "Enter");
	await expect(page.locator("#screen-device")).toBeVisible();
	await press(page, "Escape");
	await expect(page.locator("#screen-device")).toBeHidden();
	expect(await focused(page)).toBe("ac-living");
});

test("IT-HOME-011 操作ガイドの「OK」の説明が、フォーカス中の要素に合わせて変わる(3.3)", async ({ page }) => {
	await press(page, "ArrowDown", "ArrowRight");
	await expect(page.locator(".hint__action")).toHaveText("「外出」を実行する");
});

test("IT-HOME-012 家電のデータが届くまで読み込み中の表示を出し、届いたら隠す(8.2)", async ({ page }) => {
	let release;
	const held = new Promise((resolve) => (release = resolve));
	await page.route("**/api/v1/devices", async (route) => {
		await held;
		await route.continue();
	});
	await page.goto("/tv/");
	await expect(page.locator("#loading")).toBeVisible();
	await expect(page.locator("#loading")).toContainText("読み込んでいます");
	release();
	await expect(page.locator("#loading")).toBeHidden();
	await expect(page.locator(".main .card")).toHaveCount(4);
});
