import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../web/shared/js/api.js";
import { createStore } from "../../web/shared/js/store.js";
import { CLOCK_INTERVAL_MS, createHomeScreen, PHONES_INTERVAL_MS, startHomeData, WEATHER_INTERVAL_MS } from "../../web/tv/js/screens/home.js";
import { devices, ROOMS, SCENES, WEATHER } from "./fixtures.js";
import { focusedName, loadHomeDom, press } from "./helpers.js";

/** API の代わり。openEvents に渡された受け取り口を handlers に残す */
function fakeApi(overrides) {
	const api = {
		handlers: null,
		closed: false,
		getRooms: async () => ROOMS,
		getDevices: vi.fn(async () => devices()),
		getScenes: async () => SCENES,
		getNotifications: async () => [{ id: 1, read: false }, { id: 2, read: false }],
		getWeather: async () => WEATHER,
		openEvents(handlers) {
			api.handlers = handlers;
			return {
				close: () => {
					api.closed = true;
				},
			};
		},
	};
	return Object.assign(api, overrides);
}

/** setInterval の代わり。登録された関数を記録する */
function fakeTimers() {
	const timers = { calls: [], cleared: [] };
	timers.setInterval = (fn, ms) => {
		timers.calls.push([fn, ms]);
		return timers.calls.length;
	};
	timers.clearInterval = (id) => timers.cleared.push(id);
	return timers;
}

async function start(api, extra) {
	loadHomeDom();
	let t = 0;
	const home = createHomeScreen(document, { now: () => (t += 1000) });
	const store = createStore();
	const timers = fakeTimers();
	const errors = [];
	const handle = await startHomeData(
		document,
		home,
		api,
		store,
		Object.assign({ timers, now: () => new Date(2026, 10, 24, 9, 0), onError: (e) => errors.push(e) }, extra),
	);
	await Promise.resolve(); // 天気の読み込みを待つ
	return { home, store, timers, errors, handle };
}

function card(id) {
	return Array.from(document.querySelectorAll("#device-cards .card")).find((c) => c.getAttribute("data-id") === id);
}

describe("読み込み", () => {
	let ctx;
	beforeEach(async () => {
		ctx = await start(fakeApi());
	});

	it("部屋・家電・シーン・未読数・天気・時計を描き、家電カードの左上にフォーカスを当てる", () => {
		expect(document.querySelectorAll("#device-cards .card")).toHaveLength(5);
		expect(document.querySelectorAll("#room-tabs .tab")).toHaveLength(4);
		expect(document.querySelectorAll("#scenes .scene")).toHaveLength(4);
		expect(document.getElementById("notif-count").textContent).toBe("2");
		expect(document.getElementById("w-temp").textContent).toBe("12°");
		expect(document.getElementById("clock").textContent).toBe("09:00");
		expect(document.getElementById("active").textContent).toBe("2");
		expect(focusedName(ctx.home)).toBe("リビングの照明");
		expect(document.querySelector(".hint__action").textContent).toBe("リビングの照明を操作する");
	});

	it("時計は10秒ごと、天気は10分ごと、スマホの台数は10秒ごとに更新する。close で止める", () => {
		expect(ctx.timers.calls.map((c) => c[1])).toEqual([CLOCK_INTERVAL_MS, WEATHER_INTERVAL_MS, PHONES_INTERVAL_MS]);
		ctx.handle.close();
		expect(ctx.timers.cleared).toEqual([1, 2, 3]);
	});
});

describe("PC のカードの、接続中のスマホの台数(3.3・API-17)", () => {
	const phones = () => document.querySelector('.card[data-id="pc-study"] .pc-phones').textContent;

	it("API-17 の件数を出し、取り直したら変わる。家電の更新で描き直しても残る", async () => {
		let list = [{ id: "a" }, { id: "b" }];
		const api = fakeApi({ getPairedClients: async () => list });
		const ctx = await start(api);
		await new Promise((r) => setTimeout(r, 0));
		expect(phones()).toBe("2");
		list = [{ id: "a" }];
		await ctx.timers.calls[2][0]();
		expect(phones()).toBe("1");
		api.handlers.device_state({ id: "pc-study", state: { cpu_percent: 50 }, updated_at: "x" });
		expect(phones()).toBe("1");
	});

	it("取れなければ「—」", async () => {
		await start(
			fakeApi({
				getPairedClients: async () => {
					throw new ApiError(500, "INTERNAL_ERROR", "x");
				},
			}),
		);
		await new Promise((r) => setTimeout(r, 0));
		expect(phones()).toBe("—");
	});
});

describe("SSE で届いた変化(7.3)", () => {
	let api;
	let ctx;
	beforeEach(async () => {
		api = fakeApi();
		ctx = await start(api);
	});

	it("device_state:そのカードだけを書き換え、フォーカス中の要素とフォーカスの位置は変わらない", () => {
		press(ctx.home, "right");
		const focused = card("ac-living");
		api.handlers.device_state({ id: "ac-living", state: { power: true, target_temp: 25.5 }, updated_at: "T" });
		expect(card("ac-living")).toBe(focused);
		expect(focused.classList.contains("is-focused")).toBe(true);
		expect(focused.classList.contains("card--power")).toBe(true);
		expect(focused.querySelector(".metric__value").textContent).toBe("25.5°");
		expect(focusedName(ctx.home)).toBe("リビングのエアコン");
		expect(document.getElementById("active").textContent).toBe("3");
	});

	it("notification:未読数を増やす", () => {
		api.handlers.notification({ id: 9, read: false, level: "alert" });
		expect(document.getElementById("notif-count").textContent).toBe("3");
	});

	it("resync:全家電を取り直して描き直す", async () => {
		api.getDevices.mockResolvedValueOnce(devices().map((d) => (d.id === "light-living" ? Object.assign(d, { state: { power: true, brightness: 60 } }) : d)));
		await api.handlers.resync();
		expect(card("light-living").querySelector(".metric__value").textContent).toBe("60%");
	});

	it("接続の状態を操作ガイドの右端に出す(3.3)", () => {
		api.handlers.error();
		expect(document.getElementById("conn-text").textContent).toBe("· サーバに再接続しています");
		expect(document.getElementById("conn-dot").classList.contains("dot--off")).toBe(true);
		api.handlers.open();
		expect(document.getElementById("conn-text").textContent).toBe("· サーバに接続中");
		expect(document.getElementById("conn-dot").classList.contains("dot--off")).toBe(false);
	});
});

describe("読み込みに失敗したとき", () => {
	it("天気だけ失敗したら、天気パネルに「—」と出し、ほかは描く(8.1)", async () => {
		await start(
			fakeApi({
				getWeather: async () => {
					throw new ApiError(502, "EXTERNAL_API_ERROR", "x");
				},
			}),
		);
		expect(document.getElementById("w-temp").textContent).toBe("—");
		expect(document.querySelectorAll("#device-cards .card")).toHaveLength(5);
	});

	it("サーバにつながらなくても、フォーカスは1つに当たる(4.2 の1)", async () => {
		const fail = async () => {
			throw new ApiError(0, "NETWORK_ERROR", "x");
		};
		const ctx = await start(fakeApi({ getRooms: fail, getDevices: vi.fn(fail), getScenes: fail, getNotifications: fail, getWeather: fail }));
		expect(ctx.errors.map((e) => e.code)).toEqual(["NETWORK_ERROR"]);
		expect(document.querySelectorAll(".is-focused")).toHaveLength(1);
		expect(focusedName(ctx.home)).toBe("通知");
	});

	it("取り直しに失敗しても、画面はそのまま", async () => {
		const api = fakeApi();
		const ctx = await start(api);
		api.getDevices.mockRejectedValueOnce(new ApiError(0, "NETWORK_ERROR", "x"));
		await api.handlers.resync();
		expect(document.querySelectorAll("#device-cards .card")).toHaveLength(5);
		expect(ctx.errors).toHaveLength(1);
	});
});
