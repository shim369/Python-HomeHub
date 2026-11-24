// IT-DEV:家電操作画面 SC-02(設計書 3.4・8.1)
import { expect, test } from "@playwright/test";
import { focused, openTv, press, reset } from "./helpers.js";

test.beforeEach(async ({ page, request }) => {
	await reset(request);
	await openTv(page);
});

async function state(request, id) {
	return (await (await request.get("/api/v1/devices/" + id)).json()).state;
}

test("IT-DEV-001 照明:電源を ON にすると、サーバとホームのカードに反映される", async ({ page, request }) => {
	await press(page, "Enter");
	expect(await focused(page)).toBe("power");
	await press(page, "Enter");
	await expect(page.locator("#screen-device .switch")).toHaveAttribute("aria-pressed", "true");
	await expect.poll(async () => (await state(request, "light-living")).power).toBe(true);
	await press(page, "Escape");
	await expect(page.locator('.card[data-id="light-living"]')).toHaveClass(/card--power/);
});

test("IT-DEV-002 照明:明るさは←→で10%ずつ。続けた操作はまとめて送る", async ({ page, request }) => {
	await press(page, "Enter", "ArrowDown", "ArrowLeft", "ArrowLeft");
	await expect(page.locator("#screen-device .slider")).toHaveAttribute("aria-valuenow", "80");
	await expect.poll(async () => (await state(request, "light-living")).brightness).toBe(80);
});

test("IT-DEV-003 エアコン:モードと設定温度(0.5℃ずつ)", async ({ page, request }) => {
	await press(page, "ArrowRight", "Enter", "ArrowDown", "ArrowRight", "Enter");
	await expect(page.locator('[data-key="mode-heat"]')).toHaveAttribute("aria-pressed", "true");
	await press(page, "ArrowDown", "ArrowRight", "Enter", "Enter");
	await expect.poll(async () => await state(request, "ac-living")).toMatchObject({ mode: "heat", target_temp: 27 });
});

test("IT-DEV-010 カーテン:動作中に操作すると「動作中です」を出し、フォーカスはそのまま", async ({ page }) => {
	await press(page, "ArrowRight", "ArrowRight", "Enter");
	await press(page, "ArrowRight", "Enter"); // 閉じる(動き始める)
	await expect(page.locator("#screen-device .control__label").first()).toHaveText("動作中");
	await press(page, "ArrowLeft", "Enter"); // 開く
	await expect(page.locator("#toast")).toContainText("カーテンが動作中です");
	expect(await focused(page)).toBe("open");
});

test("IT-DEV-011 左上の「戻る」を選んで決定すると、ホームに戻る(Q-UI-12)", async ({ page }) => {
	await press(page, "Enter", "ArrowUp");
	expect(await focused(page)).toBe("screen-back");
	await press(page, "Enter");
	await expect(page.locator("#screen-device")).toBeHidden();
	expect(await focused(page)).toBe("light-living");
});

test("IT-DEV-012 ドアホン:鳴ったら、最後に鳴った日時と履歴に出る", async ({ page, request }) => {
	await request.post("/api/v1/dev/doorbell/ring");
	await press(page, "Escape"); // 割り込み通知を閉じる
	await press(page, "ArrowDown", "Enter");
	await expect(page.locator("#screen-device .history__item")).toHaveCount(1);
	await expect(page.locator(".doorbell-display__value")).not.toHaveText("まだ鳴っていません");
});

test("IT-DEV-013 PC:音量は←→で5ずつ", async ({ page, request }) => {
	await press(page, "ArrowRight", "ArrowDown", "Enter", "ArrowRight");
	await expect.poll(async () => (await state(request, "pc-study")).volume).toBe(45);
});
