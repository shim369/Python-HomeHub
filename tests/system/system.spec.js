// ST:システムテスト。Oracle 構成(docker compose の demo)で一通り操作し、8.2 の性能目標を測る
// テスト仕様書 docs/test/system-test-spec.md
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { expect, test } from "@playwright/test";

const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };

/** 測った値を結果に残す(テスト報告に写す) */
function record(name, value, unit) {
	test.info().annotations.push({ type: name, description: `${value}${unit}` });
	console.log(`  ${name}: ${value}${unit}`);
}

async function openTv(page) {
	await page.goto("/tv/");
	await expect(page.locator(".main .card.is-focused")).toHaveCount(1);
}

test("ST-001 Oracle 構成で一通り操作できる(家電・シーン・通知・設定・スマホ)", async ({ page, browser, request }) => {
	const health = await request.get("/api/v1/health");
	expect(health.headers()["strict-transport-security"]).toBeTruthy(); // demo(SEC-15)
	await openTv(page);

	// 家電:照明を切り替えて戻す
	const before = (await (await request.get("/api/v1/devices/light-living")).json()).state.power;
	await page.keyboard.press("Enter");
	await page.keyboard.press("Enter");
	await expect.poll(async () => (await (await request.get("/api/v1/devices/light-living")).json()).state.power).toBe(!before);
	await page.keyboard.press("Enter");
	await page.keyboard.press("Escape");

	// シーン(カーテンが動いていれば 409 になるので、どちらかのトーストが出ればよい)
	await page.keyboard.press("b");
	await page.keyboard.press("ArrowLeft");
	await page.keyboard.press("Enter");
	await expect(page.locator("#toast")).toContainText(/「外出」を実行しました|動作中です/);

	// 通知画面と設定画面が開ける
	expect((await request.get("/api/v1/notifications")).status()).toBe(200);
	await page.keyboard.press("y");
	await expect(page.locator("#screen-settings")).toBeVisible();
	await page.keyboard.press("g");

	// スマホ(demo はペアリングなし):家電タブで照明を切り替えると TV に出る
	const context = await browser.newContext(PHONE);
	const phone = await context.newPage();
	await phone.goto("/remote/");
	await expect(phone.locator(".pc__name")).toHaveText("書斎のPC");
	await phone.waitForTimeout(500);
	await phone.getByRole("tab", { name: "家電" }).tap();
	const button = phone.getByRole("button", { name: "リビングの照明の電源" });
	const pressed = await button.getAttribute("aria-pressed");
	await button.tap();
	const expected = pressed === "true" ? /card--idle/ : /card--power/;
	await expect(page.locator('.card[data-id="light-living"]')).toHaveClass(expected);
	await context.close();
});

test("ST-PERF-001 キーを押してからフォーカスが動いて描かれるまで 100ms 以内", async ({ page }) => {
	await openTv(page);
	const times = await page.evaluate(async () => {
		const result = [];
		const keys = ["ArrowRight", "ArrowLeft"];
		for (let i = 0; i < 20; i++) {
			await new Promise((r) => setTimeout(r, 200)); // 押し続けの間引き(150ms)にかからないように
			const t0 = performance.now();
			document.dispatchEvent(new KeyboardEvent("keydown", { key: keys[i % 2], bubbles: true, cancelable: true }));
			await new Promise((r) => requestAnimationFrame(() => r()));
			result.push(performance.now() - t0);
		}
		return result;
	});
	const worst = Math.max(...times);
	record("フォーカス移動の最大", worst.toFixed(1), "ms");
	expect(worst).toBeLessThan(100);
});

test("ST-PERF-002 サーバの応答は 500ms 以内(状態の変更 20 回の最大)", async ({ request }) => {
	let worst = 0;
	for (let i = 0; i < 20; i++) {
		const t0 = Date.now();
		const res = await request.patch("/api/v1/devices/light-living/state", { data: { brightness: 10 + (i % 10) * 10 } });
		expect(res.status()).toBe(200);
		worst = Math.max(worst, Date.now() - t0);
	}
	record("API-04 の最大", worst, "ms");
	expect(worst).toBeLessThan(500);
});

test("ST-PERF-003 初回表示:TV は 3 秒以内、スマホは 2 秒以内", async ({ browser }) => {
	const tv = await browser.newContext();
	const tvPage = await tv.newPage();
	let t0 = Date.now();
	await tvPage.goto("/tv/");
	await expect(tvPage.locator(".main .card.is-focused")).toHaveCount(1);
	const tvMs = Date.now() - t0;
	await tv.close();

	const phone = await browser.newContext(PHONE);
	const phonePage = await phone.newPage();
	t0 = Date.now();
	await phonePage.goto("/remote/");
	await expect(phonePage.locator(".pc__name")).toHaveText(/./);
	const phoneMs = Date.now() - t0;
	await phone.close();

	record("TV の初回表示", tvMs, "ms");
	record("スマホの初回表示", phoneMs, "ms");
	expect(tvMs).toBeLessThan(3000);
	expect(phoneMs).toBeLessThan(2000);
});

function sizeOf(paths) {
	const files = paths.flatMap(function walk(p) {
		return statSync(p).isDirectory() ? readdirSync(p).map((n) => walk(join(p, n))).flat() : [p];
	});
	return files.filter((f) => /\.(js|css)$/.test(f)).reduce((sum, f) => sum + readFileSync(f).length, 0);
}

test("ST-PERF-004 画面ごとの JavaScript と CSS の合計は 200KB 以下、フォントは合計 3MB 程度", () => {
	const web = resolve(process.cwd(), "web");
	const tv = sizeOf([join(web, "tv/js"), join(web, "tv/css"), join(web, "shared/js")]);
	const remote = sizeOf([join(web, "remote/js"), join(web, "remote/css"), join(web, "shared/js")]);
	const fonts = readdirSync(join(web, "tv/fonts"))
		.filter((n) => n.endsWith(".woff2"))
		.reduce((sum, n) => sum + statSync(join(web, "tv/fonts", n)).size, 0);
	record("TV の JS+CSS", Math.round(tv / 1024), "KB");
	record("スマホの JS+CSS", Math.round(remote / 1024), "KB");
	record("フォント", (fonts / 1024 / 1024).toFixed(2), "MB");
	expect(tv).toBeLessThanOrEqual(200 * 1024);
	expect(remote).toBeLessThanOrEqual(200 * 1024);
	expect(fonts).toBeLessThan(3.5 * 1024 * 1024);
});
