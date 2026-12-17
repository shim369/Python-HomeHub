// IT-CLD:cloud モードの接続(設計書 5.6)。テレビに出たコードを、持ち主のスマホで承認する
import { expect, test } from "@playwright/test";
import { CLOUD_PASSPHRASE, CLOUD_PORT } from "../../playwright.config.js";
import { PHONE, press } from "./helpers.js";

// Secure の Cookie を HTTPS なしで使えるのは localhost だけ
test.use({ baseURL: `http://localhost:${CLOUD_PORT}` });

let contexts = [];

test.afterEach(async () => {
	await Promise.all(contexts.map((c) => c.close()));
	contexts = [];
});

/** Cookie を別々に持つスマホ */
async function openPhone(browser, baseURL) {
	const context = await browser.newContext({ ...PHONE, baseURL });
	contexts.push(context);
	const phone = await context.newPage();
	phone.on("dialog", (d) => d.accept());
	await phone.goto("/remote/");
	return phone;
}

async function login(phone) {
	await phone.locator("#passphrase").fill(CLOUD_PASSPHRASE);
	await phone.getByRole("button", { name: "ログイン" }).tap();
	await expect(phone.getByRole("button", { name: "リビングの照明の電源" })).toBeVisible();
}

/** 持ち主のスマホで、相手の画面に出ているコードを承認する */
async function approve(owner, codeLocator) {
	await expect(codeLocator).toHaveText(/^\d{3} \d{3}$/);
	const code = await codeLocator.textContent();
	await owner.getByRole("button", { name: "端末", exact: true }).tap();
	await owner.getByLabel("画面に出ている6桁のコード").fill(code);
	await owner.getByRole("button", { name: "確認する" }).tap();
	await owner.getByRole("button", { name: "承認する" }).tap();
}

test("IT-CLD-001 テレビのコードを承認するとホームが開き、操作が連動する。解除するとコードの画面に戻る", async ({ browser, page, baseURL }) => {
	test.setTimeout(60000);
	await page.goto("/tv/");
	await expect(page.locator("#connect")).toBeVisible();
	await expect(page.locator(".connect__url")).toHaveText(baseURL + "/remote/");
	const owner = await openPhone(browser, baseURL);
	await login(owner);
	await approve(owner, page.locator(".connect__code"));
	await expect(page.locator("#connect")).toBeHidden({ timeout: 10000 });
	await expect(page.locator(".main .card.is-focused")).toHaveCount(1);
	await expect(page.locator("#conn-text")).toContainText("接続済み");

	await owner.locator(".clients__close").tap();
	await owner.getByRole("button", { name: "リビングの照明の電源" }).tap();
	await expect(page.locator('.card[data-id="light-living"]')).toHaveClass(/is-on/);

	await page.reload(); // 開き直しても、つながったまま
	await expect(page.locator(".main .card.is-focused")).toHaveCount(1);

	await owner.getByRole("button", { name: "端末", exact: true }).tap();
	await owner.getByRole("button", { name: "テレビの接続を解除" }).tap();
	await expect(owner.locator("#message")).toContainText("解除しました");
	await press(page, "Enter", "Enter"); // 次の操作で 401
	await expect(page.locator("#connect")).toBeVisible();
});

test("IT-CLD-002 ほかの人のスマホも承認でき、その端末から端末の管理はできない", async ({ browser, baseURL }) => {
	test.setTimeout(60000);
	const member = await openPhone(browser, baseURL);
	await member.getByRole("button", { name: "持ち主に承認してもらう" }).tap();
	const owner = await openPhone(browser, baseURL);
	await login(owner);
	await approve(owner, member.locator(".login__code"));
	await expect(member.getByRole("button", { name: "リビングの照明の電源" })).toBeVisible({ timeout: 10000 });
	await member.getByRole("button", { name: "端末", exact: true }).tap();
	await expect(member.getByLabel("画面に出ている6桁のコード")).toHaveCount(0);
	await member.getByRole("button", { name: "この端末の接続を解除" }).tap();
	await expect(member.locator("#passphrase")).toBeVisible();
});

test("IT-CLD-003 テレビの設定から、自分の接続を解除できる", async ({ browser, page, baseURL }) => {
	test.setTimeout(60000);
	await page.goto("/tv/");
	const owner = await openPhone(browser, baseURL);
	await login(owner);
	await approve(owner, page.locator(".connect__code"));
	await expect(page.locator(".main .card.is-focused")).toHaveCount(1, { timeout: 10000 });
	await press(page, "y", "ArrowDown", "ArrowDown", "ArrowDown");
	await expect(page.locator('[data-key="logout"]')).toHaveClass(/is-focused/);
	await press(page, "Enter", "ArrowLeft", "Enter");
	await expect(page.locator("#connect")).toBeVisible();
});

test("IT-CLD-004 合言葉が違えば理由を出す。つないでいない端末は API を使えない", async ({ browser, baseURL }) => {
	const phone = await openPhone(browser, baseURL);
	await phone.locator("#passphrase").fill("wrong");
	await phone.getByRole("button", { name: "ログイン" }).tap();
	await expect(phone.locator(".login__error")).toHaveText("合言葉が違います");
	expect((await phone.request.get("/api/v1/devices")).status()).toBe(401);
});
