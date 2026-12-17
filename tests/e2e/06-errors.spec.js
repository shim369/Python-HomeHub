// IT-ERR:エラーの表示(設計書 8.1)
import { expect, test } from "@playwright/test";
import { focused, openTv, press, reset } from "./helpers.js";

test.beforeEach(async ({ request }) => {
	await reset(request);
});

test("IT-ERR-001 オフラインの家電はグレー表示。決定で再接続を試し、だめならトースト", async ({ page, request }) => {
	await openTv(page);
	await request.put("/api/v1/dev/devices/ac-living/online", { data: { online: false } });
	await expect(page.locator('.card[data-id="ac-living"]')).toHaveClass(/is-offline/);
	await press(page, "ArrowRight", "Enter");
	await expect(page.locator("#toast")).toHaveText("リビングのエアコンに接続できません");
	await expect(page.locator("#screen-device")).toBeHidden();
	expect(await focused(page)).toBe("ac-living");
});

test("IT-ERR-002 家電操作画面の中でオフラインになったら、再接続ボタンだけになる", async ({ page, request }) => {
	await openTv(page);
	await press(page, "Enter");
	await request.put("/api/v1/dev/devices/light-living/online", { data: { online: false } });
	await expect.poll(() => focused(page)).toBe("reconnect");
	await request.put("/api/v1/dev/devices/light-living/online", { data: { online: true } });
	await press(page, "Enter");
	await expect.poll(() => focused(page)).toBe("power");
});

test("IT-ERR-003 サーバに接続できないときは全画面のエラー。再試行でつながれば閉じる", async ({ page }) => {
	await page.route("**/api/v1/**", (route) => route.abort());
	await page.goto("/tv/");
	await expect(page.locator("#offline")).toBeVisible();
	await expect(page.locator(".offline__title")).toHaveText("サーバに接続できません");
	await expect(page.locator("#loading")).toBeHidden();
	expect(await focused(page)).toBe("再試行");
	await press(page, "Escape"); // 戻るでは閉じない
	await expect(page.locator("#offline")).toBeVisible();
	await page.unroute("**/api/v1/**");
	await press(page, "Enter");
	await expect(page.locator("#offline")).toBeHidden();
	await expect(page.locator(".main .card")).toHaveCount(4);
});

test("IT-ERR-004 自動更新を断られても取り直しで追いつき、30秒以内につなぎ直す(7.3)", async ({ page, request }) => {
	test.setTimeout(60000);
	let refused = 0;
	await page.route("**/api/v1/events", (route) => {
		refused += 1;
		return route.fulfill({ status: 429, json: { error: { code: "RATE_LIMITED", message: "too many", details: {} } } });
	});
	await page.goto("/tv/");
	const card = page.locator('.card[data-id="light-living"]');
	await expect(card).toBeVisible();
	await request.patch("/api/v1/devices/light-living/state", { data: { power: true } });
	await expect(card).toHaveClass(/is-on/, { timeout: 8000 }); // 5秒ごとの取り直し
	expect(refused).toBe(1);
	await page.unroute("**/api/v1/events");
	await expect(page.locator("#conn-text")).toContainText("接続済み", { timeout: 35000 });
	await request.patch("/api/v1/devices/light-living/state", { data: { power: false } });
	await expect(card).not.toHaveClass(/is-on/, { timeout: 2000 }); // SSE ですぐ届く
});
