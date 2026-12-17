// IT-HOME:ホーム画面のフォーカス移動(設計書 4.2・4.3)。テスト仕様書 docs/test/integration-test-spec.md
import { expect, test } from "@playwright/test";
import { focused, openTv, press, reset } from "./helpers.js";

test.beforeEach(async ({ page, request }) => {
	await reset(request);
	await openTv(page);
});

test("IT-HOME-001 開いた直後は家電カードの左上にフォーカスがある", async ({ page }) => {
	expect(await focused(page)).toBe("light-living");
});

test("IT-HOME-002 家電カードの1行目から↑で、部屋タブの選択中の部屋に移る", async ({ page }) => {
	await press(page, "ArrowUp");
	expect(await focused(page)).toBe("tab:all");
});

test("IT-HOME-003 部屋タブの右端から→で通知・設定ボタンに移り、右端では動かない", async ({ page }) => {
	await press(page, "ArrowUp", "ArrowRight", "ArrowRight");
	expect(await focused(page)).toBe("tab:bedroom");
	await press(page, "ArrowRight");
	expect(await focused(page)).toBe("通知");
	await press(page, "ArrowRight", "ArrowRight");
	expect(await focused(page)).toBe("設定");
});

test("IT-HOME-004 通知ボタンから←で、最後に選んでいた部屋タブに戻る", async ({ page }) => {
	await press(page, "ArrowUp", "ArrowRight", "ArrowRight", "ArrowRight");
	await press(page, "ArrowLeft");
	expect(await focused(page)).toBe("tab:bedroom");
});

test("IT-HOME-005 部屋タブの決定で、下のカードがその部屋の家電に切り替わる", async ({ page }) => {
	await press(page, "ArrowUp", "ArrowRight", "Enter");
	await expect(page.locator("#device-cards .card:not([hidden])")).toHaveCount(3);
	await press(page, "ArrowDown");
	expect(await focused(page)).toBe("light-living");
});

test("IT-HOME-006 家電カードの1列目から←で、シーンの右の列の上(外出)に移る", async ({ page }) => {
	await press(page, "ArrowLeft");
	expect(await focused(page)).toBe("scene:away");
});

test("IT-HOME-007 シーンの右の列から→で、家電カードの最後に選んでいた要素に戻る", async ({ page }) => {
	await press(page, "ArrowDown", "ArrowLeft", "ArrowRight");
	expect(await focused(page)).toBe("curtain-bedroom");
});

test("IT-HOME-008 同じ列の下にカードがなければ、左側の一番近いカードに移る:リビングの3枚で、エアコンから↓でドアホン、↑で照明", async ({ page }) => {
	await press(page, "ArrowUp", "ArrowRight", "Enter", "ArrowDown", "ArrowRight", "ArrowDown");
	expect(await focused(page)).toBe("doorbell-living");
	await press(page, "ArrowUp");
	expect(await focused(page)).toBe("light-living");
});

test("IT-HOME-009 端では動かない(最終行の↓、2列目の→、シーンの上の行の↑・左の列の←)", async ({ page }) => {
	await press(page, "ArrowRight", "ArrowRight");
	expect(await focused(page)).toBe("ac-living");
	await press(page, "ArrowDown", "ArrowDown");
	expect(await focused(page)).toBe("doorbell-living");
	await press(page, "ArrowLeft", "ArrowLeft", "ArrowLeft", "ArrowUp", "ArrowLeft");
	expect(await focused(page)).toBe("scene:good-night");
});

test("IT-HOME-010 家電操作画面から戻ると、移る前のカードにフォーカスが戻る(4.2 の5)", async ({ page }) => {
	await press(page, "ArrowRight", "Enter");
	await expect(page.locator("#screen-device")).toBeVisible();
	await press(page, "Escape");
	await expect(page.locator("#screen-device")).toBeHidden();
	expect(await focused(page)).toBe("ac-living");
});

test("IT-HOME-011 操作ガイドの「OK」の説明が、フォーカス中の要素に合わせて変わる(3.3)", async ({ page }) => {
	await press(page, "ArrowLeft");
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
