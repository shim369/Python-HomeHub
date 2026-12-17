// IT-RMT:スマホ画面 SC-09・SC-10 と、TV 画面との連動(設計書 3.5・5.4・8.1・9.1)
import { expect, test } from "@playwright/test";
import { PORT } from "../../playwright.config.js";
import { lanAddress, openTv, PHONE, press, reset } from "./helpers.js";

let contexts = [];

test.beforeEach(async ({ request }) => {
	await reset(request);
});

// スマホのページは SSE をつないだままにするので、テストごとに閉じる(IP ごとの SSE は10本まで。SEC-13)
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

test("IT-RMT-001 スマホで操作すると、TV で開いている家電の画面に2秒以内に出る", async ({ browser, page, baseURL }) => {
	await openTv(page);
	await press(page, "Enter"); // TV で照明の画面を開く
	const phone = await openPhone(browser, baseURL);
	await phone.getByRole("button", { name: "リビングの照明の電源" }).tap();
	await expect(page.locator("#screen-device .switch")).toHaveAttribute("aria-pressed", "true", { timeout: 2000 });
});

test("IT-RMT-002 スマホで照明を ON にすると、TV のカードも ON になる", async ({ browser, page, baseURL }) => {
	await openTv(page);
	const phone = await openPhone(browser, baseURL);
	await phone.getByRole("button", { name: "リビングの照明の電源" }).tap();
	await expect(page.locator('.card[data-id="light-living"]')).toHaveClass(/is-on/);
});

test("IT-RMT-003 TV で操作すると、スマホの表示も変わる", async ({ browser, page, baseURL }) => {
	await openTv(page);
	const phone = await openPhone(browser, baseURL);
	await press(page, "Enter", "Enter"); // TV で照明の電源を ON
	await expect(phone.getByRole("button", { name: "リビングの照明の電源" })).toHaveAttribute("aria-pressed", "true");
});

test("IT-RMT-007 スマホでシーンを実行すると、結果を画面下部に出す", async ({ browser, baseURL }) => {
	const phone = await openPhone(browser, baseURL);
	await phone.getByRole("button", { name: "おやすみ" }).tap();
	await expect(phone.locator("#message")).toHaveText("「おやすみ」を実行しました");
});

test("IT-RMT-009 スマホのカードのスイッチでカーテンが動き、TV にも出る", async ({ browser, page, baseURL }) => {
	await openTv(page);
	const phone = await openPhone(browser, baseURL);
	const row = phone.locator(".device.hue-curtain");
	await phone.getByRole("button", { name: "寝室のカーテンの開け閉め" }).tap();
	await expect(row).toContainText("動作中");
	await expect(page.locator('.card[data-id="curtain-bedroom"]')).toContainText("動作中");
	await phone.getByRole("button", { name: "寝室のカーテンの開け閉め" }).tap(); // 動作中は断られる
	await expect(phone.locator("#message")).toHaveText("寝室のカーテンが動作中です。少し待ってから操作してください");
	await expect(row).toContainText("閉まっています", { timeout: 15000 });
});

test("IT-RMT-010 スマホでカードを押すとパネルが開き、明るさ・温度・モードを変えられる", async ({ browser, baseURL, request }) => {
	const phone = await openPhone(browser, baseURL);
	const state = async (id) => (await (await request.get("/api/v1/devices/" + id)).json()).state;
	await phone.locator(".device.hue-light .device__name").tap({ force: true }); // カードのどこを押しても開く
	const sheet = phone.getByRole("dialog");
	await expect(sheet).toBeVisible();
	await sheet.getByRole("slider").tap(); // 真ん中を押す
	await expect.poll(async () => (await state("light-living")).brightness).toBeLessThan(70);
	await sheet.getByRole("button", { name: "閉じる" }).tap();
	await expect(sheet).toBeHidden();
	await phone.getByRole("button", { name: "リビングのエアコンを細かく操作する" }).tap();
	await sheet.getByRole("button", { name: "設定温度を下げる" }).tap();
	await sheet.getByRole("button", { name: "暖房" }).tap();
	await expect.poll(async () => [(await state("ac-living")).target_temp, (await state("ac-living")).mode]).toEqual([25.5, "heat"]);
});

test("IT-RMT-011 スマホのカードで、明るさと設定温度を変えられる", async ({ browser, baseURL, request }) => {
	const phone = await openPhone(browser, baseURL);
	const state = async (id) => (await (await request.get("/api/v1/devices/" + id)).json()).state;
	await phone.getByRole("slider", { name: "リビングの照明の明るさ" }).tap(); // 真ん中を押す
	await expect.poll(async () => (await state("light-living")).brightness).toBeLessThan(70);
	await expect(phone.getByRole("dialog")).toBeHidden(); // パネルは開かない
	await phone.getByRole("button", { name: "リビングのエアコンの電源" }).tap();
	await phone.getByRole("button", { name: "リビングのエアコンの設定温度を下げる" }).tap();
	await expect.poll(async () => (await state("ac-living")).target_temp).toBe(25.5);
});

test("IT-RMT-012 ドアホンが鳴ると、スマホの一番上に来客の表示が出る", async ({ browser, baseURL, request }) => {
	const phone = await openPhone(browser, baseURL);
	await request.post("/api/v1/dev/doorbell/ring");
	const row = phone.locator(".device.hue-doorbell");
	await expect(row).toContainText("玄関に来客です", { timeout: 2000 });
	const top = async (sel) => (await phone.locator(sel).boundingBox()).y;
	expect(await top(".device.hue-doorbell")).toBeLessThan(await top(".device.hue-light"));
	await row.getByRole("button", { name: "確認" }).tap();
	await expect(row).toContainText("最後の呼び出し");
});

test("IT-RMT-008 家電のデータが届くまで読み込み中の表示を出し、届いたら隠す(8.2)", async ({ browser, baseURL }) => {
	const context = await browser.newContext(PHONE);
	contexts.push(context);
	const phone = await context.newPage();
	let release;
	const held = new Promise((resolve) => (release = resolve));
	await phone.route("**/api/v1/devices", async (route) => {
		await held;
		await route.continue();
	});
	await phone.goto(baseURL + "/remote/");
	await expect(phone.locator("#loading")).toBeVisible();
	release();
	await expect(phone.locator("#loading")).toBeHidden();
	await expect(phone.getByRole("button", { name: "リビングの照明の電源" })).toBeVisible();
});

test("IT-RMT-006 LAN のスマホ:PIN が違えば理由を出し、正しければ接続。解除されたら PIN の入力に戻る", async ({ browser, request }) => {
	const lan = lanAddress();
	test.skip(!lan, "LAN の IP がないため、スマホからのアクセスを再現できない");
	const phone = await openPhone(browser, `http://${lan}:${PORT}`);
	await expect(phone.locator("#pair")).toBeVisible();
	await expect(phone.locator("#loading")).toBeHidden();
	const { pin } = await (await request.post("/api/v1/pairing/pin")).json();
	const wrong = pin === "000000" ? "111111" : "000000";
	await phone.locator("#pin").fill(wrong);
	await phone.getByRole("button", { name: "接続" }).tap();
	await expect(phone.locator("#pair .pair__error")).toHaveText("PINが違います");
	await phone.locator("#pin").fill(pin);
	await phone.locator("#client-name").fill("テストのスマホ");
	await phone.getByRole("button", { name: "接続" }).tap();
	await expect(phone.locator("#remote")).toBeVisible();
	await expect(phone.getByRole("button", { name: "リビングの照明の電源" })).toBeVisible();

	const [client] = await (await request.get("/api/v1/pairing/clients")).json();
	expect(client.name).toBe("テストのスマホ");
	await request.delete("/api/v1/pairing/clients/" + client.id);
	await phone.getByRole("button", { name: "リビングの照明の電源" }).tap();
	await expect(phone.locator("#pair")).toBeVisible();
	await expect(phone.locator("#pair .pair__notice")).toHaveText("接続が解除されました。もう一度PINを入力してください");
});
