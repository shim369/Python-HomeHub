// TV ホーム画面の HTML・CSS の約束ごと。jsdom は CSS を当てないため、ファイルの中身で確かめる
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { renderHomeFixture } from "./helpers.js";

const css = readFileSync(resolve(process.cwd(), "web/tv/css/main.css"), "utf8");

// 初期データの部屋 ID(app/db/seed_data.py の ROOMS、API-01 の id)
const ROOM_IDS = ["living", "bedroom", "study"];

describe("部屋タブの絞り込み", () => {
	beforeEach(() => renderHomeFixture());

	it("隠したカードは画面から消える(.card の display: flex より hidden を優先する)", () => {
		expect(css).toMatch(/\.card\[hidden\]\s*\{[^}]*display:\s*none/);
	});

	it("部屋タブの data-room は「all」と部屋 ID", () => {
		const rooms = Array.from(document.querySelectorAll(".tab")).map((t) => t.getAttribute("data-room"));
		expect(rooms).toEqual(["all"].concat(ROOM_IDS));
	});

	it("家電カードの data-room は部屋 ID のどれか", () => {
		const cards = Array.from(document.querySelectorAll("#device-cards .card"));
		expect(cards.length).toBe(5);
		cards.forEach((card) => expect(ROOM_IDS).toContain(card.getAttribute("data-room")));
	});
});

describe("操作ガイド", () => {
	beforeEach(() => renderHomeFixture());

	it("フォーカスの当たる要素には、すべて data-hint がある", () => {
		const items = document.querySelectorAll(".tab, .icon-btn, #device-cards .card, .scene");
		expect(items.length).toBe(15);
		items.forEach((el) => expect(el.getAttribute("data-hint")).toBeTruthy());
	});
});
