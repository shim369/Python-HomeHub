// IT-NTF:割り込み通知 SC-07 と通知画面 SC-04(設計書 3.1)
import { expect, test } from "@playwright/test";
import { focused, openTv, press, reset } from "./helpers.js";

test.beforeEach(async ({ page, request }) => {
	await reset(request);
	await openTv(page);
});

test("IT-NTF-001 ドアホンが鳴ると右上に割り込み通知が出て、閉じると元の要素に戻る", async ({ page, request }) => {
	await press(page, "ArrowRight");
	await request.post("/api/v1/dev/doorbell/ring");
	await expect(page.locator("#alert")).toBeVisible();
	await expect(page.locator(".alert__message")).toHaveText("ドアホンが鳴りました");
	expect(await focused(page)).toBe("閉じる");
	await press(page, "Enter");
	await expect(page.locator("#alert")).toBeHidden();
	expect(await focused(page)).toBe("ac-living");
});

test("IT-NTF-002 割り込み通知は10秒で自動で閉じる", async ({ page, request }) => {
	await request.post("/api/v1/dev/doorbell/ring");
	await expect(page.locator("#alert")).toBeVisible();
	await expect(page.locator("#alert")).toBeHidden({ timeout: 12000 });
});

test("IT-NTF-003 未読数が増え、通知画面で既読にすると減る", async ({ page, request }) => {
	await request.post("/api/v1/dev/doorbell/ring");
	await expect(page.locator("#notif-count")).toHaveText("1");
	await press(page, "Escape", "ArrowUp", "ArrowRight", "ArrowRight", "ArrowRight", "ArrowRight", "Enter");
	await expect(page.locator("#screen-notifications")).toBeVisible();
	await expect(page.locator("#screen-notifications .list-item.is-unread")).toHaveCount(1);
	await expect(page.locator("#screen-notifications .list-item.is-focused")).toHaveClass(/is-unread/);
	await press(page, "Enter");
	await expect(page.locator("#screen-notifications .list-item.is-unread")).toHaveCount(0);
	await press(page, "Escape");
	await expect(page.locator("#notif-count")).toBeHidden();
});
