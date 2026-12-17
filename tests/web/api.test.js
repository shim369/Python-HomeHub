import { describe, expect, it, vi } from "vitest";
import { API_BASE, ApiError, createApi, POLLING_INTERVAL_MS, RECONNECT_TICKS, SILENCE_MS } from "../../web/shared/js/api.js";

/** fetch の代わり。呼ばれた URL と内容を記録し、決めたレスポンスを返す */
function fakeFetch(status, body) {
	const calls = [];
	const fn = async (url, init) => {
		calls.push({ url, init });
		return {
			ok: status >= 200 && status < 300,
			status,
			json: async () => {
				if (body === undefined) {
					throw new Error("no body");
				}
				return body;
			},
		};
	};
	return { fn, calls };
}

/** EventSource の代わり。テストからイベントを起こせる */
class FakeEventSource {
	constructor(url) {
		this.url = url;
		this.listeners = {};
		this.closed = false;
		FakeEventSource.last = this;
	}

	addEventListener(type, fn) {
		(this.listeners[type] = this.listeners[type] || []).push(fn);
	}

	emit(type, data) {
		(this.listeners[type] || []).forEach((fn) => fn({ data: data === undefined ? undefined : JSON.stringify(data) }));
	}

	close() {
		this.closed = true;
	}
}

describe("REST(5章)", () => {
	it("成功したら JSON を返す。パスは /api/v1 から", async () => {
		const { fn, calls } = fakeFetch(200, [{ id: "living", name: "リビング" }]);
		const api = createApi({ fetch: fn, EventSource: null });
		await expect(api.getRooms()).resolves.toEqual([{ id: "living", name: "リビング" }]);
		expect(calls[0].url).toBe(API_BASE + "/rooms");
		expect(calls[0].init.method).toBe("GET");
	});

	it("API ごとに、決まったメソッドとパスで呼ぶ", async () => {
		const { fn, calls } = fakeFetch(200, {});
		const api = createApi({ fetch: fn, EventSource: null });
		await api.getDevices();
		await api.getDevice("ac-living");
		await api.getScenes();
		await api.runScene("good-night");
		await api.getNotifications(true);
		await api.getNotifications(false);
		await api.markNotificationRead(3);
		await api.getWeather();
		await api.getSettings();
		await api.health();
		expect(calls.map((c) => c.init.method + " " + c.url.slice(API_BASE.length))).toEqual([
			"GET /devices",
			"GET /devices/ac-living",
			"GET /scenes",
			"POST /scenes/good-night/run",
			"GET /notifications?unread=true",
			"GET /notifications",
			"PATCH /notifications/3",
			"GET /weather",
			"GET /settings",
			"GET /health",
		]);
	});

	it("本文のある API は JSON で送る(API-04・08・11)", async () => {
		const { fn, calls } = fakeFetch(200, {});
		const api = createApi({ fetch: fn, EventSource: null });
		await api.updateDeviceState("ac-living", { target_temp: 25.5 });
		await api.putSettings({ font_size: "large", high_contrast: false, reduce_motion: true });
		expect(calls[0].init.method).toBe("PATCH");
		expect(calls[0].url).toBe(API_BASE + "/devices/ac-living/state");
		expect(JSON.parse(calls[0].init.body)).toEqual({ target_temp: 25.5 });
		expect(calls[0].init.headers["Content-Type"]).toBe("application/json");
		expect(calls[1].init.method).toBe("PUT");
	});

	it("ID は URL 用に変換する(パスを壊さない)", async () => {
		const { fn, calls } = fakeFetch(200, {});
		await createApi({ fetch: fn, EventSource: null }).getDevice("a/b c");
		expect(calls[0].url).toBe(API_BASE + "/devices/a%2Fb%20c");
	});

	it("エラーは 5.3 の code を持つ ApiError になる", async () => {
		const { fn } = fakeFetch(409, { error: { code: "DEVICE_BUSY", message: "moving", details: { a: 1 } } });
		const api = createApi({ fetch: fn, EventSource: null });
		const err = await api.runScene("away").catch((e) => e);
		expect(err).toBeInstanceOf(ApiError);
		expect(err).toBeInstanceOf(Error);
		expect([err.status, err.code, err.message, err.details]).toEqual([409, "DEVICE_BUSY", "moving", { a: 1 }]);
	});

	it("エラーの本文が読めなくても ApiError(INTERNAL_ERROR)になる", async () => {
		const { fn } = fakeFetch(500, undefined);
		const err = await createApi({ fetch: fn, EventSource: null }).health().catch((e) => e);
		expect([err.status, err.code]).toEqual([500, "INTERNAL_ERROR"]);
	});

	it("通信できないときは NETWORK_ERROR(8.1 サーバに接続できない)", async () => {
		const api = createApi({
			fetch: async () => {
				throw new TypeError("Failed to fetch");
			},
			EventSource: null,
		});
		const err = await api.getDevices().catch((e) => e);
		expect([err.status, err.code]).toEqual([0, "NETWORK_ERROR"]);
	});
});

describe("SSE(API-12・7.3)", () => {
	it("3種類のイベントを JSON にして渡す", () => {
		const got = [];
		const api = createApi({ fetch: vi.fn(), EventSource: FakeEventSource });
		api.openEvents({
			device_state: (d) => got.push(["device_state", d]),
			notification: (d) => got.push(["notification", d]),
			scene_done: (d) => got.push(["scene_done", d]),
		});
		const es = FakeEventSource.last;
		expect(es.url).toBe(API_BASE + "/events");
		es.emit("device_state", { id: "ac-living", state: { power: true } });
		es.emit("notification", { id: 1 });
		es.emit("scene_done", { scene_id: "away" });
		expect(got).toEqual([
			["device_state", { id: "ac-living", state: { power: true } }],
			["notification", { id: 1 }],
			["scene_done", { scene_id: "away" }],
		]);
	});

	it("切れたあとにつながり直したら、全家電を取り直す(resync)", () => {
		const log = [];
		const api = createApi({ fetch: vi.fn(), EventSource: FakeEventSource });
		const conn = api.openEvents({
			resync: () => log.push("resync"),
			open: () => log.push("open"),
			error: () => log.push("error"),
		});
		const es = FakeEventSource.last;
		es.emit("open");
		es.emit("error");
		es.emit("open");
		expect(log).toEqual(["open", "error", "resync", "open"]);
		conn.close();
		expect(es.closed).toBe(true);
	});

	it("SSE を使えないブラウザでは、5秒ごとに取り直す(7.3)", () => {
		const timers = { setInterval: vi.fn(() => 7), clearInterval: vi.fn() };
		const resync = vi.fn();
		const conn = createApi({ fetch: vi.fn(), EventSource: null, timers }).openEvents({ resync });
		expect(timers.setInterval).toHaveBeenCalledWith(expect.any(Function), POLLING_INTERVAL_MS);
		timers.setInterval.mock.calls[0][0]();
		expect(resync).toHaveBeenCalledTimes(1);
		conn.close();
		expect(timers.clearInterval).toHaveBeenCalledWith(7);
	});

	/** 登録した setInterval を、順に呼べるようにする */
	function intervals() {
		const list = [];
		return {
			list,
			setInterval: (fn, ms) => list.push({ fn, ms, on: true }),
			clearInterval: (id) => (list[id - 1].on = false),
			tick: () => list.filter((t) => t.on).forEach((t) => t.fn()),
			active: () => list.filter((t) => t.on).length,
		};
	}

	it("サーバに断られたら、5秒ごとに取り直しながら30秒ごとにつなぎ直す。つながったら取り直しをやめる(7.3)", () => {
		const timers = intervals();
		const resync = vi.fn();
		const conn = createApi({ fetch: vi.fn(), EventSource: FakeEventSource, timers, now: () => 0 }).openEvents({ resync });
		const first = FakeEventSource.last;
		first.readyState = 0; // 切れただけなら、ブラウザの自動再接続に任せる
		first.emit("error");
		expect(timers.active()).toBe(1); // 見張りだけ
		first.readyState = 2;
		first.emit("error");
		expect(timers.active()).toBe(2);
		expect(timers.list[1].ms).toBe(POLLING_INTERVAL_MS);
		for (let i = 0; i < RECONNECT_TICKS - 1; i++) {
			timers.tick();
		}
		expect(resync).toHaveBeenCalledTimes(RECONNECT_TICKS - 1);
		expect(FakeEventSource.last).toBe(first);
		timers.tick();
		const second = FakeEventSource.last;
		expect(second).not.toBe(first);
		second.readyState = 2; // また断られても、タイマーは増やさない
		second.emit("error");
		expect(timers.active()).toBe(2);
		second.readyState = 1;
		second.emit("open");
		expect(timers.active()).toBe(1);
		conn.close();
		expect(second.closed).toBe(true);
		expect(timers.active()).toBe(0);
	});

	it("40秒何も届かなければ、切れたとみなしてつなぎ直す。ping が届いていれば何もしない(7.3)", () => {
		const timers = intervals();
		let time = 0;
		const log = [];
		createApi({ fetch: vi.fn(), EventSource: FakeEventSource, timers, now: () => time }).openEvents({
			resync: () => log.push("resync"),
			open: () => log.push("open"),
			error: () => log.push("error"),
		});
		const first = FakeEventSource.last;
		first.readyState = 1;
		first.emit("open");
		time = SILENCE_MS - 1;
		first.emit("ping", {});
		time += SILENCE_MS - 1;
		timers.tick();
		expect(FakeEventSource.last).toBe(first);
		time += 1;
		timers.tick();
		const second = FakeEventSource.last;
		expect(second).not.toBe(first);
		expect(first.closed).toBe(true);
		expect(log).toEqual(["open", "error"]);
		second.readyState = 1;
		second.emit("open");
		expect(log).toEqual(["open", "error", "resync", "open"]);
		expect(timers.active()).toBe(1);
	});
});
