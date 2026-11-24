// IT-RMT:スマホ画面 SC-09・SC-10 と、TV 画面との連動(設計書 3.5・5.4・8.1・9.1)
import { expect, test } from "@playwright/test";
import { PORT } from "../../playwright.config.js";
import { lanAddress, openTv, PHONE, press, reset } from "./helpers.js";

let contexts = [];

test.beforeEach(async ({ request }) => {
	await reset(request);
});

// スマホのページは SSE をつないだままにするので、テストごとに閉じる(IP ごとの SSE は3本まで。SEC-13)
test.afterEach(async () => {
	await Promise.all(contexts.map((c) => c.close()));
	contexts = [];
});

/** スマホの大きさのページを開く(PC 自身から開くので、ペアリングは省かれる。Q-DEMO-02) */
async function openPhone(browser, base) {
	const context = await browser.newContext(PHONE);
	contexts.push(context);
	const phone = await context.newPage();
	await phone.goto((base || "") + "/remote/");
	// SSE がつながる前に TV で操作すると、その変化を受け取りそこねるので少し待つ
	await phone.waitForLoadState("networkidle").catch(() => {});
	await phone.waitForTimeout(500);
	return phone;
}

test("IT-RMT-001 スマホで音量を変えると、TV の PC の画面に2秒以内に出る", async ({ browser, page, baseURL }) => {
	await openTv(page);
	await press(page, "ArrowRight", "ArrowDown", "Enter"); // TV で PC の画面を開く
	const phone = await openPhone(browser, baseURL);
	await expect(phone.locator(".pc__name")).toHaveText("書斎のPC");
	await phone.locator(".volume__input").fill("70");
	await expect(page.locator("#screen-device .slider")).toHaveAttribute("aria-valuenow", "70", { timeout: 2000 });
});

test("IT-RMT-002 スマホの家電タブで照明を ON にすると、TV のカードも ON になる", async ({ browser, page, baseURL }) => {
	await openTv(page);
	const phone = await openPhone(browser, baseURL);
	await phone.getByRole("tab", { name: "家電" }).tap();
	await phone.getByRole("button", { name: "リビングの照明の電源" }).tap();
	await expect(page.locator('.card[data-id="light-living"]')).toHaveClass(/card--power/);
});

test("IT-RMT-003 TV で操作すると、スマホの表示も変わる", async ({ browser, page, baseURL }) => {
	await openTv(page);
	const phone = await openPhone(browser, baseURL);
	await phone.getByRole("tab", { name: "家電" }).tap();
	await press(page, "Enter", "Enter"); // TV で照明の電源を ON
	await expect(phone.getByRole("button", { name: "リビングの照明の電源" })).toHaveAttribute("aria-pressed", "true");
});

test("IT-RMT-004 スリープは確認ダイアログで「やめる」なら送らない", async ({ browser, baseURL, request }) => {
	const phone = await openPhone(browser, baseURL);
	await phone.getByRole("button", { name: "スリープ" }).tap();
	await expect(phone.locator(".confirm__title")).toHaveText("PCをスリープしますか");
	await phone.getByRole("button", { name: "やめる" }).tap();
	await expect(phone.locator("#confirm")).toBeHidden();
	// 4回送れる(=まだ1回も送っていない)ことで確かめる。上限は1分に3回(SEC-06)
	for (let i = 0; i < 3; i++) {
		expect((await request.post("/api/v1/devices/pc-study/commands", { data: { command: "sleep" } })).status()).toBe(202);
	}
});

test("IT-RMT-005 スライド送り・アプリ起動を API-10 で送り、結果を画面下部に出す", async ({ browser, baseURL }) => {
	const phone = await openPhone(browser, baseURL);
	await phone.getByRole("button", { name: "次へ" }).tap();
	await phone.getByRole("button", { name: "Keynote" }).tap();
	await expect(phone.locator("#message")).toHaveText("Keynoteを起動しました");
});

test("IT-RMT-006 LAN のスマホ:PIN が違えば理由を出し、正しければ接続。解除されたら PIN の入力に戻る", async ({ browser, request }) => {
	const lan = lanAddress();
	test.skip(!lan, "LAN の IP がないため、スマホからのアクセスを再現できない");
	const phone = await openPhone(browser, `http://${lan}:${PORT}`);
	await expect(phone.locator("#pair")).toBeVisible();
	const { pin } = await (await request.post("/api/v1/pairing/pin")).json();
	const wrong = pin === "000000" ? "111111" : "000000";
	await phone.locator("#pin").fill(wrong);
	await phone.getByRole("button", { name: "接続" }).tap();
	await expect(phone.locator(".pair__error")).toHaveText("PINが違います");
	await phone.locator("#pin").fill(pin);
	await phone.locator("#client-name").fill("テストのスマホ");
	await phone.getByRole("button", { name: "接続" }).tap();
	await expect(phone.locator("#remote")).toBeVisible();
	await expect(phone.locator(".pc__name")).toHaveText("書斎のPC");

	const [client] = await (await request.get("/api/v1/pairing/clients")).json();
	expect(client.name).toBe("テストのスマホ");
	await request.delete("/api/v1/pairing/clients/" + client.id);
	await phone.getByRole("button", { name: "ミュート" }).tap();
	await expect(phone.locator("#pair")).toBeVisible();
	await expect(phone.locator(".pair__notice")).toHaveText("接続が解除されました。もう一度PINを入力してください");
});
