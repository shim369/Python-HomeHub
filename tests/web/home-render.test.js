import { beforeEach, describe, expect, it } from "vitest";
import {
	greetingOf,
	isActive,
	lastRingText,
	renderCards,
	renderClock,
	renderScenes,
	renderSummary,
	renderTabs,
	renderUnread,
	renderWeather,
	statusOf,
	updateCard,
} from "../../web/tv/js/screens/home-render.js";
import { devices, ROOMS, SCENES, WEATHER } from "./fixtures.js";
import { loadHomeDom, renderHomeFixture } from "./helpers.js";

function card(id) {
	return Array.from(document.querySelectorAll("#device-cards .card")).find((c) => c.getAttribute("data-id") === id);
}

function device(id, patch) {
	const d = devices().find((x) => x.id === id);
	return Object.assign(d, patch, { state: Object.assign({}, d.state, patch && patch.state) });
}

describe("家電の表示上の状態(3.3・8.1・8.3)", () => {
	it.each([
		["照明 ON", device("light-living", { state: { power: true } }), "power", "ON"],
		["照明 OFF", device("light-living"), "idle", "OFF"],
		["エアコン ON", device("ac-living", { state: { power: true } }), "power", "ON"],
		["カーテン 開", device("curtain-bedroom"), "power", "開"],
		["カーテン 閉", device("curtain-bedroom", { state: { position: 0 } }), "idle", "閉"],
		["カーテン 動作中", device("curtain-bedroom", { state: { position: 40, moving: true } }), "power", "動作中"],
		["ドアホン", device("doorbell-living"), "idle", "待機中"],
		["オフライン", device("light-living", { online: false, state: { power: true } }), "idle", "オフライン"],
	])("%s", (_name, d, mode, label) => {
		const st = statusOf(d);
		expect([st.mode, st.label]).toEqual([mode, label]);
	});

	it("稼働中:照明・エアコンは ON、カーテンは開き具合 > 0。オフラインとドアホンは数えない", () => {
		expect(devices().filter(isActive).map((d) => d.id)).toEqual(["curtain-bedroom"]);
		expect(isActive(device("light-living", { state: { power: true } }))).toBe(true);
		expect(isActive(device("light-living", { online: false, state: { power: true } }))).toBe(false);
		expect(isActive(device("curtain-bedroom", { state: { position: 0 } }))).toBe(false);
	});

	it("ドアホンの最後の呼び出し", () => {
		expect(lastRingText(null)).toBe("まだ鳴っていません");
		expect(lastRingText("2026-11-24T09:05:00+09:00")).toBe("11月24日 09:05");
	});
});

describe("家電カード", () => {
	beforeEach(() => renderHomeFixture());

	it("API の並び順で4枚", () => {
		const ids = Array.from(document.querySelectorAll("#device-cards .card")).map((c) => c.getAttribute("data-id"));
		expect(ids).toEqual(["light-living", "ac-living", "curtain-bedroom", "doorbell-living"]);
	});

	const read = (c) => ["room", "name", "number", "unit", "note"].map((k) => c.querySelector(".card__" + k).textContent);

	it("部屋・名前(部屋名は省く)・大きな値・説明", () => {
		expect(read(card("light-living"))).toEqual(["リビング", "照明", "オフ", "", "明るさ 100%"]);
		expect(read(card("ac-living"))).toEqual(["リビング", "エアコン", "オフ", "", "室温 27.5°"]);
		expect(read(card("curtain-bedroom"))).toEqual(["寝室", "カーテン", "100", "%", "開き具合"]);
		expect(read(card("doorbell-living"))).toEqual(["リビング", "ドアホン", "待機中", "", "まだ鳴っていません"]);
		expect(card("ac-living").getAttribute("aria-label")).toBe("リビングのエアコン OFF 冷房 設定26.0度 室温27.5度");
	});

	it("稼働中のカード:値・目盛り・絵に渡す割合", () => {
		updateCard(card("ac-living"), device("ac-living", { state: { power: true, mode: "heat", target_temp: 23 } }), "リビング");
		const c = card("ac-living");
		expect(read(c)).toEqual(["リビング", "エアコン", "23.0", "°", "暖房  室温 27.5°"]);
		expect(c.classList.contains("is-on")).toBe(true);
		expect(c.classList.contains("is-heat")).toBe(true);
		expect(c.style.getPropertyValue("--level")).toBe("0.5"); // 16〜30℃ の真ん中
		const ticks = Array.from(c.querySelectorAll(".scale__ticks span"));
		expect(ticks).toHaveLength(29); // 0.5℃ ごと
		expect(ticks.findIndex((t) => t.classList.contains("is-current"))).toBe(14);
		expect(c.querySelector(".scale").textContent).toBe("1630");
	});

	it("家電の種類ごとの絵を出す。知らない種類でもカードは出す", () => {
		expect(card("light-living").querySelector(".lamp")).not.toBeNull();
		expect(card("ac-living").querySelector(".ac-unit")).not.toBeNull();
		expect(card("curtain-bedroom").querySelectorAll(".drape")).toHaveLength(2);
		expect(card("doorbell-living").querySelector(".doorphone")).not.toBeNull();
		renderCards(document, [Object.assign(device("light-living"), { id: "x", type: "fan", name: "扇風機" })], ROOMS);
		expect(read(card("x"))).toEqual(["リビング", "扇風機", "—", "", ""]);
	});

	it("オフラインの家電はグレー表示で、カードはフォーカスできるまま(8.1)", () => {
		updateCard(card("light-living"), device("light-living", { online: false }), "リビング");
		const c = card("light-living");
		expect(c.classList.contains("is-offline")).toBe(true);
		expect(c.querySelector(".card__number").textContent).toBe("オフライン");
		expect(c.hidden).toBe(false);
	});

	it("操作ガイド:ドアホンは「履歴を見る」、ほかは「操作する」", () => {
		expect(card("doorbell-living").getAttribute("data-hint")).toBe("ドアホンの履歴を見る");
		expect(card("light-living").getAttribute("data-hint")).toBe("リビングの照明を操作する");
	});

	it("書き換えても同じ要素のままで、フォーカス(is-focused)と絞り込み(hidden)を保つ", () => {
		const before = card("ac-living");
		before.classList.add("is-focused");
		renderCards(document, [device("ac-living", { state: { power: true } })].concat(devices().filter((d) => d.id !== "ac-living")), ROOMS);
		expect(card("ac-living")).toBe(before);
		expect(before.classList.contains("is-focused")).toBe(true);
		expect(before.classList.contains("is-on")).toBe(true);
		// API の並び順に並べ直す
		expect(document.querySelector("#device-cards .card").getAttribute("data-id")).toBe("ac-living");
	});

	it("なくなった家電のカードは消し、増えた家電のカードは足す", () => {
		const list = devices().slice(0, 2).concat([Object.assign(device("light-living"), { id: "light-2", name: "照明2" })]);
		renderCards(document, list, ROOMS);
		expect(Array.from(document.querySelectorAll("#device-cards .card")).map((c) => c.getAttribute("data-id"))).toEqual([
			"light-living",
			"ac-living",
			"light-2",
		]);
	});

	it("家電名などの文字は、HTML として解釈せずにそのまま出す(SEC-07)", () => {
		const evil = Object.assign(device("light-living"), { name: '<img src=x onerror="alert(1)">' });
		updateCard(card("light-living"), evil, "<b>部屋</b>");
		const c = card("light-living");
		expect(c.querySelector("img")).toBeNull();
		expect(c.querySelector("b")).toBeNull();
		expect(c.querySelector(".card__name").textContent).toBe('<img src=x onerror="alert(1)">');
	});
});

describe("部屋タブ", () => {
	beforeEach(() => renderHomeFixture());

	it("「すべて」+ 部屋。それぞれの家電の台数", () => {
		const tabs = Array.from(document.querySelectorAll("#room-tabs .tab"));
		expect(tabs.map((t) => t.textContent)).toEqual(["すべて4", "リビング3", "寝室1"]);
		expect(tabs[0].getAttribute("aria-selected")).toBe("true");
	});

	it("描き直しても選択中の部屋と、絞り込みを保つ", () => {
		document.querySelectorAll("#room-tabs .tab").forEach((t) => t.setAttribute("aria-selected", String(t.getAttribute("data-room") === "bedroom")));
		renderTabs(document, ROOMS, devices());
		renderCards(document, devices(), ROOMS);
		expect(document.querySelector('#room-tabs .tab[aria-selected="true"]').getAttribute("data-room")).toBe("bedroom");
		expect(Array.from(document.querySelectorAll("#device-cards .card")).filter((c) => !c.hidden).map((c) => c.getAttribute("data-id"))).toEqual(["curtain-bedroom"]);
	});

	it("選択中の部屋がなくなったら「すべて」に戻る", () => {
		document.querySelectorAll("#room-tabs .tab").forEach((t) => t.setAttribute("aria-selected", String(t.getAttribute("data-room") === "bedroom")));
		renderTabs(document, ROOMS.slice(0, 1), devices());
		expect(document.querySelector('#room-tabs .tab[aria-selected="true"]').getAttribute("data-room")).toBe("all");
	});
});

describe("シーン", () => {
	beforeEach(() => renderHomeFixture());

	it("3つ + 「すべて」。短い説明と、赤・青のカラーボタンの目印", () => {
		const scenes = Array.from(document.querySelectorAll("#scenes .scene"));
		expect(scenes.map((s) => s.querySelector(".scene__name").textContent)).toEqual(["おやすみ", "外出", "映画モード", "すべて"]);
		expect(scenes.map((s) => (s.querySelector(".scene__desc") || {}).textContent)).toEqual(["消灯・閉める", "消灯・空調・閉", "暗くして集中", "シーンの一覧"]);
		expect(scenes[0].querySelector(".color-key--red")).not.toBeNull();
		expect(scenes[1].querySelector(".color-key--blue")).not.toBeNull();
		expect(scenes[2].querySelector(".color-key")).toBeNull();
		expect(scenes[3].getAttribute("data-hint")).toBe("シーンの一覧を開く");
	});

	it("4つ以上あっても、ホームには先頭の3つだけ。知らないシーンは説明なし", () => {
		renderScenes(document, [{ id: "x", name: "読書" }].concat(SCENES));
		const scenes = Array.from(document.querySelectorAll("#scenes .scene"));
		expect(scenes).toHaveLength(4);
		expect(scenes[0].querySelector(".scene__desc")).toBeNull();
		expect(scenes[0].getAttribute("data-hint")).toBe("「読書」を実行する");
	});
});

describe("天気・時計・稼働中の台数・未読数", () => {
	beforeEach(() => loadHomeDom());

	it("天気:気温は四捨五入して「°」、最高・最低、更新時刻", () => {
		renderWeather(document, WEATHER);
		expect(document.getElementById("w-temp").textContent).toBe("12°");
		expect(document.getElementById("w-cond").textContent).toBe("晴れ");
		expect(document.getElementById("w-max").textContent).toBe("15°");
		expect(document.getElementById("w-min").textContent).toBe("8°");
		expect(document.getElementById("w-updated").textContent).toBe("09:05");
		expect(document.getElementById("w-sub").hidden).toBe(false);
	});

	it("天気を取得できないときは「—」と「天気を取得できません」(8.1)", () => {
		renderWeather(document, null);
		expect(document.getElementById("w-temp").textContent).toBe("—");
		expect(document.getElementById("w-cond").textContent).toBe("天気を取得できません");
		expect(document.getElementById("w-sub").hidden).toBe(true);
		expect(document.getElementById("w-when").hidden).toBe(true);
	});

	it.each([
		[3, "こんばんは"],
		[4, "おはようございます"],
		[10, "おはようございます"],
		[11, "こんにちは"],
		[17, "こんにちは"],
		[18, "こんばんは"],
	])("%i時のあいさつは「%s」(3.3)", (hour, text) => {
		expect(greetingOf(hour)).toBe(text);
	});

	it("時計と日付", () => {
		renderClock(document, new Date(2026, 10, 24, 7, 5));
		expect(document.getElementById("clock").textContent).toBe("07:05");
		expect(document.getElementById("date").textContent).toBe("11月24日 火曜日");
		expect(document.getElementById("greeting").textContent).toBe("おはようございます");
	});

	it("4台中 1台が稼働中", () => {
		renderSummary(document, devices());
		expect(document.getElementById("total").textContent).toBe("4");
		expect(document.getElementById("active").textContent).toBe("1");
	});

	it("未読数のバッジ。0件なら隠す", () => {
		renderUnread(document, 3);
		expect(document.getElementById("notif-count").textContent).toBe("3");
		expect(document.getElementById("notif-count").hidden).toBe(false);
		expect(document.getElementById("notif-button").getAttribute("aria-label")).toBe("通知 未読3件");
		renderUnread(document, 120);
		expect(document.getElementById("notif-count").textContent).toBe("99+");
		renderUnread(document, 0);
		expect(document.getElementById("notif-count").hidden).toBe(true);
		expect(document.getElementById("notif-button").getAttribute("aria-label")).toBe("通知");
	});
});
