// SC-02〜08(家電操作・シーン・通知・設定・確認ダイアログ・割り込み通知・接続エラー)と router の積み重ねのテスト
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../web/shared/js/api.js";
import { createStore } from "../../web/shared/js/store.js";
import { createRouter } from "../../web/tv/js/router.js";
import { ALERT_DURATION_MS, createAlert } from "../../web/tv/js/screens/alert.js";
import { createDeviceScreen, SEND_DELAY_MS } from "../../web/tv/js/screens/device.js";
import { createDialog } from "../../web/tv/js/screens/dialog.js";
import { createNotificationsScreen } from "../../web/tv/js/screens/notifications.js";
import { createOffline } from "../../web/tv/js/screens/offline.js";
import { createScenesScreen, sceneLines } from "../../web/tv/js/screens/scenes.js";
import { applySettings, createSettingsScreen } from "../../web/tv/js/screens/settings.js";
import { describeChanges, errorMessage } from "../../web/tv/js/ui.js";
import { devices, ROOMS } from "./fixtures.js";
import { loadHomeDom } from "./helpers.js";

/** setTimeout・setInterval の代わり。run() で登録された関数を呼ぶ */
function fakeTimers() {
	const t = { pending: new Map(), next: 1 };
	const add = (fn, ms) => {
		const id = t.next++;
		t.pending.set(id, { fn, ms });
		return id;
	};
	t.setTimeout = add;
	t.setInterval = add;
	t.clearTimeout = (id) => t.pending.delete(id);
	t.clearInterval = (id) => t.pending.delete(id);
	/** setInterval のように、消さずに1回ずつ呼ぶ */
	t.run = () => {
		Array.from(t.pending.values()).forEach(({ fn }) => fn());
	};
	/** setTimeout のように一度だけ呼んで消す */
	t.fire = () => {
		const list = Array.from(t.pending.entries());
		t.pending.clear();
		list.forEach(([, { fn }]) => fn());
	};
	return t;
}

/** ホームの代わりの画面(router の一番下) */
function fakeHome() {
	return {
		root: null,
		calls: [],
		open() {
			this.calls.push("open");
		},
		close() {},
		resume() {
			this.calls.push("resume");
		},
		handleAction(action) {
			this.calls.push(action);
			return false;
		},
		focusElement: () => true,
	};
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function focused(root) {
	const el = root.querySelector(".is-focused");
	return el ? el.textContent.trim() : null;
}

let router;
let home;
let store;

beforeEach(() => {
	loadHomeDom();
	home = fakeHome();
	router = createRouter(document);
	router.start(home);
	store = createStore();
	store.setRooms(ROOMS);
	store.setDevices(devices());
});

afterEach(() => {
	vi.restoreAllMocks();
});

describe("router の積み重ね", () => {
	function screen(name, log) {
		return {
			open: () => log.push(name + ":open"),
			close: () => log.push(name + ":close"),
			resume: () => log.push(name + ":resume"),
			handleAction: () => false,
			focusElement: () => true,
		};
	}

	it("push で上に開き、戻るで閉じて前の画面のフォーカスを戻す", () => {
		const log = [];
		router.push(screen("a", log));
		expect(router.depth()).toBe(2);
		expect(document.getElementById("hint-back").hidden).toBe(false);
		router.handleAction("back", false);
		expect(log).toEqual(["a:open", "a:close"]);
		expect(home.calls).toContain("resume");
		expect(router.depth()).toBe(1);
		expect(document.getElementById("hint-back").hidden).toBe(true);
	});

	it("ホームでは戻るで何もしない", () => {
		expect(router.back()).toBe(false);
	});

	it("緑のキーでホームまで戻る", () => {
		const log = [];
		router.push(screen("a", log));
		router.push(screen("b", log));
		router.handleAction("green", false);
		expect(log).toEqual(["a:open", "b:open", "b:close", "a:close"]);
		expect(router.depth()).toBe(1);
	});

	it("黄・赤・青は onColorKey に渡す", () => {
		const keys = [];
		const r = createRouter(document, { onColorKey: (k) => keys.push(k) });
		r.start(fakeHome());
		["yellow", "red", "blue"].forEach((k) => r.handleAction(k, false));
		expect(keys).toEqual(["yellow", "red", "blue"]);
	});

	it("重ねた表示の間は、キーをそれだけに渡し、ほかの画面へは行かない", () => {
		const log = [];
		const keys = [];
		const r = createRouter(document, { onColorKey: (k) => keys.push(k) });
		r.start(fakeHome());
		const overlay = screen("o", log);
		r.openOverlay(overlay);
		r.openOverlay(overlay); // 2回目は何もしない
		r.handleAction("yellow", false);
		r.handleAction("back", false);
		expect(keys).toEqual([]);
		expect(r.isOverlayOpen(overlay)).toBe(true);
		r.closeOverlay(overlay);
		r.closeOverlay(overlay);
		expect(log).toEqual(["o:open", "o:close"]);
	});
});

describe("SC-06 確認ダイアログ", () => {
	it("初期フォーカスは「いいえ」で、戻るは「いいえ」と同じ", async () => {
		const dialog = createDialog(document, router);
		const answer = dialog.confirm({ title: "「おやすみ」を実行しますか", lines: ["リビングの照明:OFF"] });
		const root = document.getElementById("dialog");
		expect(root.hidden).toBe(false);
		expect(focused(root)).toBe("いいえ");
		expect(root.querySelector(".dialog__lines").textContent).toBe("リビングの照明:OFF");
		router.handleAction("back", false);
		expect(await answer).toBe(false);
		expect(root.hidden).toBe(true);
		expect(home.calls).toContain("resume");
	});

	it("「はい」で true になる", async () => {
		const dialog = createDialog(document, router);
		const answer = dialog.confirm({ title: "t", lines: [], yesLabel: "解除する" });
		router.handleAction("left", false);
		expect(focused(document.getElementById("dialog"))).toBe("解除する");
		router.handleAction("enter", false);
		expect(await answer).toBe(true);
	});

	it("出ている間にもう一度出すと、前のものは「いいえ」で閉じる", async () => {
		const dialog = createDialog(document, router);
		const first = dialog.confirm({ title: "1" });
		dialog.confirm({ title: "2" });
		expect(await first).toBe(false);
		expect(document.querySelector(".dialog__title").textContent).toBe("2");
	});
});

describe("SC-07 割り込み通知", () => {
	const ring = { id: 1, level: "alert", message: "玄関のドアホンが鳴りました", created_at: "2026-11-24T09:00:00+09:00" };

	it("「閉じる」にフォーカスし、10秒で自動で閉じる", () => {
		const timers = fakeTimers();
		const alert = createAlert(document, router, { timers });
		alert.show(ring);
		const root = document.getElementById("alert");
		expect(root.hidden).toBe(false);
		expect(focused(root)).toBe("閉じる");
		expect(Array.from(timers.pending.values())[0].ms).toBe(ALERT_DURATION_MS);
		timers.fire();
		expect(root.hidden).toBe(true);
	});

	it("表示中に次の通知が来たら入れ替えて数え直す。戻るでも閉じる", () => {
		const timers = fakeTimers();
		const alert = createAlert(document, router, { timers });
		alert.show(ring);
		alert.show(Object.assign({}, ring, { message: "2回目" }));
		expect(timers.pending.size).toBe(1);
		expect(document.querySelector(".alert__message").textContent).toBe("2回目");
		router.handleAction("back", false);
		expect(document.getElementById("alert").hidden).toBe(true);
		expect(timers.pending.size).toBe(0);
	});
});

describe("SC-08 接続エラー", () => {
	it("つながらないときだけ出し、戻るでは閉じない。つながったら閉じて読み込み直す", async () => {
		const timers = fakeTimers();
		let up = false;
		const api = {
			health: async () => {
				if (!up) {
					throw new ApiError(0, "NETWORK_ERROR", "x");
				}
				return { status: "ok" };
			},
		};
		const recovered = vi.fn();
		const offline = createOffline(document, router, api, { timers, onRecovered: recovered });
		await offline.check();
		const root = document.getElementById("offline");
		expect(root.hidden).toBe(false);
		expect(focused(root)).toBe("再試行");
		router.handleAction("back", false);
		expect(root.hidden).toBe(false);
		await offline.retry();
		expect(root.hidden).toBe(false);
		up = true;
		router.handleAction("enter", false); // 再試行
		await flush();
		expect(root.hidden).toBe(true);
		expect(recovered).toHaveBeenCalledTimes(1);
		expect(timers.pending.size).toBe(0);
	});

	it("サーバのエラー(つながってはいる)では出さない", async () => {
		const api = { health: async () => Promise.reject(new ApiError(500, "INTERNAL_ERROR", "x")) };
		const offline = createOffline(document, router, api, { timers: fakeTimers() });
		await offline.check();
		expect(document.getElementById("offline").hidden).toBe(true);
	});
});

describe("SC-02 家電操作", () => {
	function open(id, apiOverrides) {
		const timers = fakeTimers();
		const api = Object.assign(
			{
				updateDeviceState: vi.fn(async (deviceId, changes) => {
					const d = store.findDevice(deviceId);
					return { id: deviceId, state: Object.assign({}, d.state, changes), updated_at: "x", online: true };
				}),
				getNotifications: async () => [{ id: 9, device_id: "doorbell-living", created_at: "2026-11-24T09:00:00+09:00" }],
				getDevice: vi.fn(),
			},
			apiOverrides,
		);
		const screen = createDeviceScreen(document, { api, store, router, timers });
		router.push(screen, { id });
		return { screen, api, timers, root: document.getElementById("screen-device") };
	}

	it("照明:電源を先に画面で変えてから送る(楽観的更新)", async () => {
		const { api, timers, root } = open("light-living");
		expect(root.querySelector(".screen__title").textContent).toBe("リビングの照明");
		expect(focused(root)).toBe("電源OFF");
		router.handleAction("enter", false);
		expect(store.findDevice("light-living").state.power).toBe(true);
		expect(focused(root)).toBe("電源ON"); // 描き直してもフォーカスは同じ部品
		timers.fire();
		expect(api.updateDeviceState).toHaveBeenCalledWith("light-living", { power: true });
	});

	it("照明:明るさは ←→ で 10% ずつ。続けた操作は 0.5 秒まとめて1回で送る", () => {
		const { api, timers } = open("light-living");
		router.handleAction("down", false);
		router.handleAction("left", false);
		router.handleAction("left", false);
		expect(store.findDevice("light-living").state.brightness).toBe(80);
		expect(timers.pending.size).toBe(1);
		expect(Array.from(timers.pending.values())[0].ms).toBe(SEND_DELAY_MS);
		timers.fire();
		expect(api.updateDeviceState).toHaveBeenCalledTimes(1);
		expect(api.updateDeviceState).toHaveBeenCalledWith("light-living", { brightness: 80 });
	});

	it("スライダーは端より先へ行かず、上下はフォーカスの移動", () => {
		const { timers, root } = open("light-living");
		router.handleAction("down", false);
		router.handleAction("right", false); // 100 のまま
		expect(timers.pending.size).toBe(0);
		router.handleAction("up", false);
		expect(focused(root)).toBe("電源OFF");
	});

	it("送信に失敗したら元に戻し、エラーを知らせる", async () => {
		const { timers } = open("light-living", {
			updateDeviceState: async () => {
				throw new ApiError(503, "DEVICE_OFFLINE", "offline");
			},
		});
		router.handleAction("enter", false);
		timers.fire();
		await flush();
		const d = store.findDevice("light-living");
		expect(d.state.power).toBe(false);
		expect(d.online).toBe(false);
		expect(document.getElementById("toast").textContent).toBe("リビングの照明に接続できません");
	});

	it("エアコン:設定温度は 0.5℃ずつ、モードは選んだものだけ押された表示", () => {
		const { timers, root } = open("ac-living");
		router.handleAction("down", false); // 冷房
		router.handleAction("right", false); // 暖房
		router.handleAction("enter", false);
		expect(root.querySelector('[data-key="mode-heat"]').getAttribute("aria-pressed")).toBe("true");
		expect(root.querySelector('[data-key="mode-cool"]').getAttribute("aria-pressed")).toBe("false");
		router.handleAction("down", false); // −
		router.handleAction("enter", false);
		expect(store.findDevice("ac-living").state.target_temp).toBe(25.5);
		timers.fire();
	});

	it("カーテン:動作中は送らずに知らせる", () => {
		store.applyDeviceState({ id: "curtain-bedroom", state: { moving: true } });
		const { api, timers } = open("curtain-bedroom");
		router.handleAction("enter", false); // 開く
		expect(timers.pending.size).toBe(0);
		expect(api.updateDeviceState).not.toHaveBeenCalled();
		expect(document.getElementById("toast").textContent).toContain("動作中");
	});

	it("カーテン:閉じるで開き具合 0 を送る", () => {
		const { api, timers } = open("curtain-bedroom");
		router.handleAction("right", false);
		router.handleAction("enter", false);
		timers.fire();
		expect(api.updateDeviceState).toHaveBeenCalledWith("curtain-bedroom", { position: 0 });
	});

	it("ドアホン:履歴はこのドアホンの通知を出す", async () => {
		const { root } = open("doorbell-living");
		await flush();
		expect(root.querySelectorAll(".history__item")).toHaveLength(1);
	});

	it("PC:音量は 5 ずつ。閉じるときは、まだ送っていない変更を送る", () => {
		const { api, root } = open("pc-study");
		expect(focused(root)).toContain("音量");
		router.handleAction("right", false);
		router.handleAction("back", false);
		expect(api.updateDeviceState).toHaveBeenCalledWith("pc-study", { volume: 45 });
		expect(router.depth()).toBe(1);
	});

	it("オフラインの家電は再接続ボタンだけ出す", async () => {
		store.applyDeviceState({ id: "light-living", state: {}, online: false });
		const { api, root } = open("light-living", {
			getDevice: vi.fn(async () => ({ id: "light-living", state: { power: false, brightness: 100 }, updated_at: "x", online: true })),
		});
		expect(focused(root)).toBe("再接続");
		router.handleAction("enter", false);
		await flush();
		expect(api.getDevice).toHaveBeenCalledWith("light-living");
		expect(focused(root)).toBe("電源OFF");
	});

	it("左上の「戻る」は ↑ で選べ、決定でも、クリックでも前の画面に戻る(Q-UI-12)", () => {
		const { root } = open("ac-living");
		expect(focused(root)).toBe("電源OFF"); // 初期フォーカスは「戻る」ではない
		router.handleAction("down", false);
		router.handleAction("up", false);
		router.handleAction("up", false);
		expect(focused(root)).toBe("戻る");
		router.handleAction("enter", false);
		expect(router.depth()).toBe(1);

		open("light-living");
		router.listen();
		document.querySelector("#screen-device .back-button").click();
		expect(router.depth()).toBe(1);
	});

	it("描き直しても「戻る」は1つだけで、選んでいれば選んだまま", () => {
		const { root } = open("pc-study");
		router.handleAction("up", false);
		store.applyDeviceState({ id: "pc-study", state: { cpu_percent: 50 } });
		expect(root.querySelectorAll(".back-button")).toHaveLength(1);
		expect(focused(root)).toBe("戻る");
	});

	it("ドアホンは操作がないので「戻る」だけにフォーカスが当たる", () => {
		const { root } = open("doorbell-living");
		expect(focused(root)).toBe("戻る");
	});

	it("SSE で状態が変わったら描き直す", () => {
		const { root } = open("pc-study");
		store.applyDeviceState({ id: "pc-study", state: { cpu_percent: 99 } });
		expect(root.querySelector(".metrics__value").textContent).toBe("99.0%");
	});
});

describe("SC-03 シーン", () => {
	it("中身を家電名つきで出し、決定で runScene を呼ぶ", () => {
		store.setScenes([{ id: "good-night", name: "おやすみ", actions: [{ device_id: "light-living", changes: { power: false } }] }]);
		const runScene = vi.fn();
		router.push(createScenesScreen(document, { store, runScene }));
		const root = document.getElementById("screen-scenes");
		expect(root.querySelector(".list-item__text").textContent).toBe("リビングの照明:OFF");
		router.handleAction("enter", false);
		expect(runScene).toHaveBeenCalledWith("good-night");
	});

	it("知らない家電は ID のまま出す", () => {
		expect(sceneLines({ actions: [{ device_id: "x", changes: { position: 50 } }] }, store)).toEqual(["x:開き具合50%"]);
	});
});

describe("SC-04 通知", () => {
	it("初期フォーカスは先頭の未読。決定で既読にして未読数を減らす", async () => {
		store.setUnreadCount(1);
		const api = {
			getNotifications: async () => [
				{ id: 2, level: "info", message: "既読", read: true, created_at: "2026-11-24T09:00:00+09:00" },
				{ id: 1, level: "alert", message: "ドアホン", read: false, created_at: "2026-11-24T08:00:00+09:00" },
			],
			markNotificationRead: vi.fn(async () => ({})),
		};
		router.push(createNotificationsScreen(document, { api, store, router }));
		await flush();
		const root = document.getElementById("screen-notifications");
		expect(root.querySelector(".is-focused .list-item__title").textContent).toBe("ドアホン");
		router.handleAction("enter", false);
		expect(api.markNotificationRead).toHaveBeenCalledWith(1);
		expect(store.get().unreadCount).toBe(0);
		expect(root.querySelectorAll(".is-unread")).toHaveLength(0);
	});

	it("既読にできなかったら未読に戻す", async () => {
		store.setUnreadCount(1);
		const api = {
			getNotifications: async () => [{ id: 1, level: "warn", message: "m", read: false, created_at: "2026-11-24T08:00:00+09:00" }],
			markNotificationRead: async () => {
				throw new ApiError(500, "INTERNAL_ERROR", "x");
			},
		};
		router.push(createNotificationsScreen(document, { api, store, router }));
		await flush();
		router.handleAction("enter", false);
		await flush();
		expect(store.get().unreadCount).toBe(1);
		expect(document.querySelectorAll("#screen-notifications .is-unread")).toHaveLength(1);
	});

	it("通知がなければ、初期フォーカスは「戻る」", async () => {
		const api = { getNotifications: async () => [] };
		router.push(createNotificationsScreen(document, { api, store, router }));
		await flush();
		router.handleAction("enter", false);
		expect(router.depth()).toBe(1);
	});
});

describe("SC-05 設定", () => {
	function api(overrides) {
		return Object.assign(
			{
				getSettings: async () => ({ font_size: "standard", high_contrast: false, reduce_motion: false }),
				putSettings: vi.fn(async (s) => s),
				getPairedClients: vi.fn(async () => [{ id: 3, name: "iPhone", last_used_at: null }]),
				issuePin: async () => ({ pin: "123456", url: "http://192.168.0.2:8000/remote/", expires_at: new Date(300000).toISOString() }),
				revokePairedClient: vi.fn(async () => null),
			},
			overrides,
		);
	}

	afterEach(() => applySettings(document, { font_size: "standard", high_contrast: false, reduce_motion: false }));

	it("表示設定を <html> のクラスに当てる", () => {
		applySettings(document, { font_size: "large", high_contrast: true, reduce_motion: true });
		expect(Array.from(document.documentElement.classList).sort()).toEqual(["font-large", "high-contrast", "reduce-motion"]);
	});

	it("切り替えると、すぐ画面に当てて API-11 で送る", async () => {
		const a = api();
		const dialog = createDialog(document, router);
		router.push(createSettingsScreen(document, { api: a, dialog, timers: fakeTimers() }));
		await flush();
		router.handleAction("down", false); // ハイコントラスト
		router.handleAction("enter", false);
		expect(document.documentElement.classList.contains("high-contrast")).toBe(true);
		expect(a.putSettings).toHaveBeenCalledWith({ font_size: "standard", high_contrast: true, reduce_motion: false });
	});

	it("送れなかったら元に戻す", async () => {
		const a = api({
			putSettings: async () => {
				throw new ApiError(500, "INTERNAL_ERROR", "x");
			},
		});
		router.push(createSettingsScreen(document, { api: a, dialog: createDialog(document, router), timers: fakeTimers() }));
		await flush();
		router.handleAction("right", false); // 文字サイズ 大
		router.handleAction("enter", false);
		await flush();
		expect(document.documentElement.classList.contains("font-large")).toBe(false);
	});

	it("「スマホを接続」で PIN と残り時間を出し、閉じたら数えるのをやめる", async () => {
		const timers = fakeTimers();
		let now = 0;
		const screen = createSettingsScreen(document, { api: api(), dialog: createDialog(document, router), timers, now: () => now });
		router.push(screen);
		await flush();
		["down", "down", "down"].forEach((k) => router.handleAction(k, false));
		router.handleAction("enter", false);
		await flush();
		const root = document.getElementById("screen-settings");
		expect(root.querySelector(".pin__code").textContent).toBe("1 2 3 4 5 6");
		expect(root.querySelector(".pin__rest").textContent).toBe("残り 5:00");
		now = 300000;
		timers.run();
		expect(root.querySelector(".pin__rest").textContent).toContain("期限が切れました");
		router.handleAction("back", false);
		expect(timers.pending.size).toBe(0);
	});

	it("PC 以外から PIN を出そうとしたら(403)、PC の画面から行うよう知らせる", async () => {
		const a = api({
			issuePin: async () => {
				throw new ApiError(403, "FORBIDDEN", "x");
			},
		});
		router.push(createSettingsScreen(document, { api: a, dialog: createDialog(document, router), timers: fakeTimers() }));
		await flush();
		["down", "down", "down"].forEach((k) => router.handleAction(k, false));
		router.handleAction("enter", false);
		await flush();
		expect(document.getElementById("toast").textContent).toBe("スマホの接続は、サーバを動かしているPCの画面からだけ行えます");
	});

	it("接続中のスマホを、確認してから解除する", async () => {
		const a = api();
		const dialog = createDialog(document, router);
		router.push(createSettingsScreen(document, { api: a, dialog, timers: fakeTimers() }));
		await flush();
		["down", "down", "down", "down"].forEach((k) => router.handleAction(k, false));
		expect(focused(document.getElementById("screen-settings"))).toContain("iPhone");
		router.handleAction("enter", false);
		expect(document.querySelector(".dialog__title").textContent).toContain("iPhone");
		router.handleAction("left", false);
		router.handleAction("enter", false);
		await flush();
		expect(a.revokePairedClient).toHaveBeenCalledWith(3);
	});
});

describe("ui.js", () => {
	it("エラーを 8.1 の文言にする", () => {
		expect(errorMessage({ code: "DEVICE_BUSY" }, "寝室のカーテン")).toBe("寝室のカーテンが動作中です。少し待ってから操作してください");
		expect(errorMessage({ code: "DEVICE_OFFLINE" })).toBe("家電に接続できません");
		expect(errorMessage({ code: "PC_CONTROL_UNAVAILABLE" })).toBe("PCでこの操作を実行できませんでした");
		expect(errorMessage({ code: "RATE_LIMITED" })).toBe("操作が多すぎます。少し待ってください");
		expect(errorMessage({ code: "VALIDATION_ERROR" })).toBeNull();
		expect(errorMessage({ code: "NETWORK_ERROR" })).toBe("操作できませんでした。もう一度お試しください");
	});

	it("変更内容を短い日本語にする", () => {
		expect(describeChanges({ power: true, brightness: 30 })).toBe("ON・明るさ30%");
		expect(describeChanges({ mode: "heat", target_temp: 22 })).toBe("暖房・22.0℃");
		expect(describeChanges({ position: 0 })).toBe("閉める");
		expect(describeChanges({ position: 100 })).toBe("開ける");
		expect(describeChanges({ volume: 10, muted: true })).toBe("音量10・ミュート");
		expect(describeChanges({ muted: false, foo: 1 })).toBe("ミュート解除・foo=1");
	});
});
