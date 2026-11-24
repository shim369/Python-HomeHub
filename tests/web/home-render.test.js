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
		["PC オンライン", device("pc-study"), "net", "オンライン"],
		["PC ネットワーク切断(#51)", device("pc-study", { state: { network: false } }), "idle", "ネットワーク切断"],
		["オフライン", device("light-living", { online: false, state: { power: true } }), "idle", "オフライン"],
	])("%s", (_name, d, mode, label) => {
		const st = statusOf(d);
		expect([st.mode, st.label]).toEqual([mode, label]);
	});

	it("稼働中:照明・エアコンは ON、カーテンは開き具合 > 0、PC はオンライン。オフラインとドアホンは数えない", () => {
		expect(devices().filter(isActive).map((d) => d.id)).toEqual(["curtain-bedroom", "pc-study"]);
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

	it("API の並び順で5枚。PC は2列分の幅で、実機バッジがある", () => {
		const ids = Array.from(document.querySelectorAll("#device-cards .card")).map((c) => c.getAttribute("data-id"));
		expect(ids).toEqual(["light-living", "ac-living", "curtain-bedroom", "doorbell-living", "pc-study"]);
		expect(card("pc-study").classList.contains("card--wide")).toBe(true);
		expect(card("pc-study").querySelector(".chip").textContent).toBe("実機");
	});

	it("エアコン:部屋名とモード、設定温度、室温", () => {
		const c = card("ac-living");
		expect(c.querySelector(".card__room").textContent).toBe("リビング · 冷房");
		expect(c.querySelector(".metric__value").textContent).toBe("26.0°");
		expect(c.querySelector(".aside-chip").textContent).toBe("室温 27.5°");
		expect(c.getAttribute("aria-label")).toBe("リビングのエアコン OFF 冷房 設定26.0度 室温27.5度");
	});

	it("照明・カーテン:値とバー", () => {
		expect(card("light-living").querySelector(".metric__value").textContent).toBe("100%");
		expect(card("curtain-bedroom").classList.contains("card--power")).toBe(true);
		expect(card("curtain-bedroom").querySelector(".bar__fill").style.getPropertyValue("--value")).toBe("1");
	});

	it("PC:CPU・メモリのリング、音量。スマホの台数は API がないので —(Q-UI-03)", () => {
		const c = card("pc-study");
		expect(Array.from(c.querySelectorAll(".ring__text")).map((t) => t.textContent)).toEqual(["12.5%", "63%"]);
		expect(c.querySelector(".ring__value").getAttribute("stroke-dasharray")).toBe("34.6 276.5");
		expect(Array.from(c.querySelectorAll(".pc-meta__row")).map((r) => r.textContent)).toEqual(["音量 40", "スマホ接続 —"]);
	});

	it("PC がミュートなら「ミュート」と出す", () => {
		updateCard(card("pc-study"), device("pc-study", { state: { muted: true } }), "書斎");
		expect(card("pc-study").querySelector(".pc-meta__row").textContent).toBe("ミュート 40");
	});

	it("オフラインの家電はグレー表示で、カードはフォーカスできるまま(8.1)", () => {
		updateCard(card("light-living"), device("light-living", { online: false }), "リビング");
		const c = card("light-living");
		expect(c.classList.contains("is-offline")).toBe(true);
		expect(c.querySelector(".pill").textContent).toBe("オフライン");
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
		expect(before.classList.contains("card--power")).toBe(true);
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
		expect(tabs.map((t) => t.textContent)).toEqual(["すべて5", "リビング3", "寝室1", "書斎1"]);
		expect(tabs[0].getAttribute("aria-selected")).toBe("true");
	});

	it("描き直しても選択中の部屋と、絞り込みを保つ", () => {
		document.querySelectorAll("#room-tabs .tab").forEach((t) => t.setAttribute("aria-selected", String(t.getAttribute("data-room") === "study")));
		renderTabs(document, ROOMS, devices());
		renderCards(document, devices(), ROOMS);
		expect(document.querySelector('#room-tabs .tab[aria-selected="true"]').getAttribute("data-room")).toBe("study");
		expect(Array.from(document.querySelectorAll("#device-cards .card")).filter((c) => !c.hidden).map((c) => c.getAttribute("data-id"))).toEqual(["pc-study"]);
	});

	it("選択中の部屋がなくなったら「すべて」に戻る", () => {
		document.querySelectorAll("#room-tabs .tab").forEach((t) => t.setAttribute("aria-selected", String(t.getAttribute("data-room") === "study")));
		renderTabs(document, ROOMS.slice(0, 2), devices());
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

	it("5台中 2台が稼働中", () => {
		renderSummary(document, devices());
		expect(document.getElementById("total").textContent).toBe("5");
		expect(document.getElementById("active").textContent).toBe("2");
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
