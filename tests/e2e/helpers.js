// 結合テストの共通部品
import { networkInterfaces } from "node:os";
import { expect } from "@playwright/test";

/** 開発用 API で、すべてを初期状態に戻す(Q-IT-01) */
export async function reset(request) {
	const res = await request.post("/api/v1/dev/reset");
	expect(res.status()).toBe(204);
}

/** TV 画面を開き、家電カードが描かれて初期フォーカスが当たるまで待つ */
export async function openTv(page) {
	await page.goto("/tv/");
	await expect(page.locator(".main .card.is-focused")).toHaveCount(1);
	await expect(page.locator("#conn-text")).toContainText("接続済み");
}

/** リモコンのキーを順に押す(矢印・Enter・Escape・r g y b) */
export async function press(page, ...keys) {
	for (const key of keys) {
		await page.keyboard.press(key);
		await page.waitForTimeout(170); // 押し続けの間引き(150ms)にかからないように
	}
}

/**
 * 今キーを受け取っている層(重ねた表示 → 開いている画面 → ホーム)でフォーカスされている要素の名前。
 * 家電カードは家電 ID、部屋タブは "tab:部屋 ID"、シーンは "scene:シーン ID"(「すべて」は scene:all)、
 * それ以外は data-key か表示されている文字。
 */
export function focused(page) {
	return page.evaluate(() => {
		const layers = ["#dialog", "#alert", "#offline", ".screen"];
		let root = document.querySelector(".main");
		for (const sel of layers) {
			const open = Array.from(document.querySelectorAll(sel)).filter((n) => !n.hidden);
			if (open.length) {
				root = open[0];
				break;
			}
		}
		const el = root.querySelector(".is-focused");
		if (!el) {
			return null;
		}
		if (el.matches(".card")) return el.getAttribute("data-id");
		if (el.matches(".tab")) return "tab:" + el.getAttribute("data-room");
		if (el.matches(".scene")) return "scene:" + (el.getAttribute("data-scene") || "all");
		if (el.matches(".icon-btn")) return el.getAttribute("aria-label").split(" ")[0];
		return el.getAttribute("data-key") || el.textContent.trim();
	});
}

/** この Mac の LAN の IP(スマホからのアクセスを再現する。なければ null) */
export function lanAddress() {
	for (const list of Object.values(networkInterfaces())) {
		for (const a of list || []) {
			if (a.family === "IPv4" && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address)) {
				return a.address;
			}
		}
	}
	return null;
}

/** スマホの画面の大きさ(3.5 幅 360〜430px) */
export const PHONE = { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true };
