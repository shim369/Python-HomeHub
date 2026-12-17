// スマホ画面(SC-09・SC-10)のテスト
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../web/shared/js/api.js";
import { createStore } from "../../web/shared/js/store.js";
import { viewOf } from "../../web/shared/js/looks.js";
import { SEND_DELAY_MS } from "../../web/shared/js/sender.js";
import { createDevicesPanel, RING_MS } from "../../web/remote/js/devices.js";
import { createPairScreen, createTokenStore, pairErrorMessage, TOKEN_KEY } from "../../web/remote/js/pair.js";
import { createBanner, createMessage, feedback, MESSAGE_MS, RETRY_INTERVAL_MS } from "../../web/remote/js/ui.js";
import { devices, ROOMS, SCENES } from "./fixtures.js";

function loadRemoteDom() {
	const html = readFileSync(resolve(process.cwd(), "web/remote/index.html"), "utf8");
	document.body.innerHTML = html.match(/<body>([\s\S]*)<\/body>/)[1].replace(/<script[\s\S]*?<\/script>/g, "");
}

/** setTimeout・setInterval の代わり */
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
	/** 一度だけ呼んで消す(setTimeout) */
	t.fire = () => {
		const list = Array.from(t.pending.values());
		t.pending.clear();
		list.forEach(({ fn }) => fn());
	};
	return t;
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function fakeStorage() {
	const data = new Map();
	return {
		getItem: (k) => (data.has(k) ? data.get(k) : null),
		setItem: (k, v) => data.set(k, v),
		removeItem: (k) => data.delete(k),
		data,
	};
}

let store;
let message;

beforeEach(() => {
	loadRemoteDom();
	store = createStore();
	store.setRooms(ROOMS);
	store.setDevices(devices());
	store.setScenes(SCENES);
	message = { show: vi.fn(), error: vi.fn() };
});

describe("トークンの保存", () => {
	it("localStorage に保存し、消せる", () => {
		const storage = fakeStorage();
		const tokens = createTokenStore(storage);
		tokens.set("abc");
		expect(storage.data.get(TOKEN_KEY)).toBe("abc");
		expect(tokens.get()).toBe("abc");
		tokens.clear();
		expect(tokens.get()).toBeNull();
	});

	it("localStorage を使えなくても、開いている間はメモリで持つ", () => {
		const broken = {
			getItem: () => {
				throw new Error("denied");
			},
			setItem: () => {
				throw new Error("denied");
			},
			removeItem: () => {
				throw new Error("denied");
			},
		};
		const tokens = createTokenStore(broken);
		tokens.set("abc");
		expect(tokens.get()).toBe("abc");
		tokens.clear();
		expect(tokens.get()).toBeNull();
	});
});

describe("SC-10 ペアリング", () => {
	const failed = (reason) => new ApiError(422, "PAIRING_FAILED", "x", { reason });

	it("失敗の理由を 8.1 の文言にする", () => {
		expect(pairErrorMessage(failed("mismatch"))).toBe("PINが違います");
		expect(pairErrorMessage(failed("expired"))).toBe("PINの期限が切れました。TVで新しいPINを表示してください");
		expect(pairErrorMessage(failed("no_pin"))).toContain("期限が切れました");
		expect(pairErrorMessage(failed("too_many_failures"))).toContain("新しいPIN");
		expect(pairErrorMessage(new ApiError(0, "NETWORK_ERROR", "x"))).toContain("同じWi-Fi");
		expect(pairErrorMessage(new ApiError(429, "RATE_LIMITED", "x"))).toBe("操作が多すぎます。少し待ってください");
	});

	function setup(pairImpl) {
		const tokens = createTokenStore(fakeStorage());
		const onPaired = vi.fn();
		const api = { pair: vi.fn(pairImpl) };
		const screen = createPairScreen(document, { api, tokens, onPaired });
		screen.show();
		const pin = document.getElementById("pin");
		const type = (value) => {
			pin.value = value;
			pin.dispatchEvent(new Event("input"));
		};
		return { tokens, onPaired, api, screen, pin, type, submit: document.querySelector("#pair button[type=submit]") };
	}

	it("数字6桁になるまで「接続」を押せない。数字以外は消す", () => {
		const { type, pin, submit } = setup();
		type("12a3");
		expect(pin.value).toBe("123");
		expect(submit.disabled).toBe(true);
		type("1234567");
		expect(pin.value).toBe("123456");
		expect(submit.disabled).toBe(false);
	});

	it("接続できたらトークンを保存して SC-09 へ", async () => {
		const { type, tokens, onPaired, api, screen } = setup(async () => ({ client_id: "c1", name: "自分のiPhone", token: "tok" }));
		document.getElementById("client-name").value = " 自分のiPhone ";
		type("123456");
		await screen.pair();
		expect(api.pair).toHaveBeenCalledWith("123456", "自分のiPhone");
		expect(tokens.get()).toBe("tok");
		expect(onPaired).toHaveBeenCalled();
	});

	it("端末名が空なら null を送る", async () => {
		const { type, api, screen } = setup(async () => ({ client_id: "c1", name: "スマホ", token: "tok" }));
		type("123456");
		await screen.pair();
		expect(api.pair).toHaveBeenCalledWith("123456", null);
	});

	it("PIN が違えば入力欄の下に理由を出す", async () => {
		const { type, screen, onPaired, submit } = setup(async () => {
			throw failed("mismatch");
		});
		type("123456");
		document.querySelector("#pair form").dispatchEvent(new Event("submit", { cancelable: true }));
		await flush();
		const error = document.querySelector(".pair__error");
		expect(error.hidden).toBe(false);
		expect(error.textContent).toBe("PINが違います");
		expect(document.getElementById("pin").getAttribute("aria-invalid")).toBe("true");
		expect(submit.disabled).toBe(false);
		expect(onPaired).not.toHaveBeenCalled();
		await screen.pair(); // もう一度送れる
	});

	it("6桁でなければ送らない", async () => {
		const { type, api, screen } = setup();
		type("12");
		await screen.pair();
		expect(api.pair).not.toHaveBeenCalled();
	});

	it("接続が解除されたときは、その知らせを出す", () => {
		const { screen } = setup();
		screen.show("接続が解除されました。もう一度PINを入力してください");
		const notice = document.querySelector(".pair__notice");
		expect(notice.hidden).toBe(false);
		expect(notice.textContent).toContain("接続が解除されました");
		screen.hide();
		expect(document.getElementById("pair").hidden).toBe(true);
	});
});

describe("SC-09 家電とシーン", () => {
	function setup(apiOverrides) {
		const api = Object.assign({ updateDeviceState: vi.fn(async () => ({})), runScene: vi.fn(async () => ({})) }, apiOverrides);
		const tab = createDevicesPanel(document, { api, store, message, nav: { vibrate: () => {} } });
		tab.render();
		return { tab, api, root: document.getElementById("devices") };
	}

	it("部屋の順に並べてドアホンを最後に置き、カードに部屋名を出す。ドアホン以外にスイッチを出す", () => {
		const { root } = setup();
		expect(Array.from(root.querySelectorAll(".device__name")).map((n) => n.textContent)).toEqual(["照明", "エアコン", "カーテン", "ドアホン"]);
		expect(Array.from(root.querySelectorAll(".device__room")).map((n) => n.textContent)).toEqual(["リビング", "リビング", "寝室"]);
		expect(root.querySelectorAll(".power")).toHaveLength(3); // 照明・エアコン・カーテン
	});

	it("電源を先に切り替え、失敗したら戻す", async () => {
		const { root } = setup({
			updateDeviceState: async () => {
				throw new ApiError(503, "DEVICE_OFFLINE", "x");
			},
		});
		root.querySelector(".power").click();
		expect(store.findDevice("light-living").state.power).toBe(true);
		await flush();
		expect(store.findDevice("light-living").state.power).toBe(false);
		expect(store.findDevice("light-living").online).toBe(false);
		expect(message.error).toHaveBeenCalled();
		expect(root.querySelector(".power").disabled).toBe(true);
	});

	it("シーンを実行して知らせる。失敗は家電名つきで知らせる", async () => {
		const { root, api } = setup();
		root.querySelector(".scene-button").click();
		await flush();
		expect(api.runScene).toHaveBeenCalledWith("good-night");
		expect(message.show).toHaveBeenCalledWith("「おやすみ」を実行しました");

		const err = new ApiError(409, "DEVICE_BUSY", "device curtain-bedroom is moving");
		const t = setup({
			runScene: async () => {
				throw err;
			},
		});
		await t.tab.runScene(SCENES[0], null);
		expect(message.error).toHaveBeenCalledWith(err, "寝室のカーテン");
	});

	it("家電の状態が変わったら、その行だけを書き換える(ボタンは作り直さない)", () => {
		const { root } = setup();
		const power = root.querySelector(".power");
		const row = power.closest(".device");
		expect(row.querySelector(".device__name").textContent).toBe("照明"); // 部屋名は別に出すので省く
		expect(row.querySelector(".device__value").textContent).toBe("オフ");
		store.applyDeviceState({ id: "light-living", state: { power: true, brightness: 30 } });
		expect(root.querySelector(".power")).toBe(power);
		expect(power.getAttribute("aria-pressed")).toBe("true");
		expect(row.classList.contains("is-on")).toBe(true);
		expect(row.querySelector(".device__value").textContent).toBe("30%");
		expect(row.style.getPropertyValue("--level")).toBe("0.3"); // 絵の明るさ
		expect(row.querySelector(".lamp")).not.toBeNull();
	});

	it("稼働中の台数を上に出し、状態が変わったら数え直す", () => {
		setup();
		const summary = document.getElementById("summary");
		expect(summary.textContent).toBe("4台中1台が稼働中"); // カーテンが開いている
		store.applyDeviceState({ id: "light-living", state: { power: true } });
		expect(summary.textContent).toBe("4台中2台が稼働中");
		store.setDevices([]);
		expect(summary.textContent).toBe("");
	});

	it("シーンのボタンに名前と短い説明を出す。知らないシーンは名前だけ", () => {
		const { root } = setup();
		expect(root.querySelector(".scene-button").textContent).toBe("おやすみ消灯・閉める");
		store.setScenes([{ id: "new", name: "新しいシーン", actions: [] }]);
		expect(root.querySelector(".scene-button").textContent).toBe("新しいシーン");
		store.setScenes([]);
		expect(root.querySelector(".scenes")).toBeNull();
	});

	it("カードに出す値と説明(TV と共通)", () => {
		const text = (d) => {
			const v = viewOf(d);
			return [v.value + v.unit, v.label + v.note];
		};
		expect(devices().map(text)).toEqual([["オフ", "明るさ 100%"], ["オフ", "室温 27.5°"], ["100%", "開き具合"], ["待機中", "まだ鳴っていません"]]);
		expect(text({ type: "light", online: true, state: { power: true, brightness: 30 } })).toEqual(["30%", "明るさ"]);
		expect(text({ type: "aircon", online: true, state: { power: true, mode: "cool", target_temp: 26, current_temp: 27 } })).toEqual(["26.0°", "冷房  室温 27.0°"]);
		expect(text({ type: "curtain", online: true, state: { moving: true, position: 40 } })).toEqual(["40%", "動作中"]);
		expect(text({ type: "curtain", online: true, state: { moving: false, position: 0 } })).toEqual(["閉", "閉まっています"]);
		expect(text({ type: "doorbell", online: true, state: { last_ring_at: "2026-11-24T09:05:00+09:00" } })).toEqual(["待機中", "最後の呼び出し 11月24日 09:05"]);
		expect(text({ type: "light", online: false, state: {} })).toEqual(["オフライン", "接続できません"]);
	});
});

describe("SC-09 細かい操作(3.5)", () => {
	let timers;
	let api;
	let root;
	const sheet = () => document.getElementById("sheet");
	const openCard = (name) => root.querySelector(`[aria-label="${name}を細かく操作する"]`).click();
	const byLabel = (label) => document.querySelector(`[aria-label="${label}"]`);
	const drag = (value) => {
		const range = document.querySelector(".range");
		range.value = String(value);
		range.dispatchEvent(new Event("input"));
		return range;
	};
	const state = (id) => store.findDevice(id).state;

	beforeEach(() => {
		document.getElementById("remote").hidden = false; // 隠れたままだとフォーカスできない
		timers = fakeTimers();
		// 本物と同じく、変えたあとの状態を返す
		api = {
			updateDeviceState: vi.fn(async (id, changes) => ({ id, online: true, state: Object.assign({}, state(id), changes) })),
			runScene: vi.fn(async () => ({})),
		};
		createDevicesPanel(document, { api, store, message, timers, nav: {} }).render();
		root = document.getElementById("devices");
	});

	const curtainSwitch = () => byLabel("寝室のカーテンの開け閉め");
	const pressed = () => curtainSwitch().getAttribute("aria-pressed");

	it("カーテンのスイッチ:押した向きにすぐ変わり、動いている間もそのまま。開き具合は届いた値で変わる", async () => {
		api.updateDeviceState.mockResolvedValue({ id: "curtain-bedroom", online: true, state: { position: 100, moving: true } });
		expect(pressed()).toBe("true");
		curtainSwitch().click();
		expect(api.updateDeviceState).toHaveBeenCalledWith("curtain-bedroom", { position: 0 });
		expect(state("curtain-bedroom")).toEqual({ position: 100, moving: true });
		expect(pressed()).toBe("false");
		await flush();
		store.applyDeviceState({ id: "curtain-bedroom", state: { position: 40 } });
		expect(pressed()).toBe("false");
		store.applyDeviceState({ id: "curtain-bedroom", state: { position: 0, moving: false } });
		expect(pressed()).toBe("false");
		curtainSwitch().click();
		expect(api.updateDeviceState).toHaveBeenLastCalledWith("curtain-bedroom", { position: 100 });
		expect(pressed()).toBe("true");
	});

	it("カーテンのスイッチ:途中まで開いていればオンで、押すと閉める。ほかの画面から動かしたときも追いつく", () => {
		store.applyDeviceState({ id: "curtain-bedroom", state: { position: 30 } });
		expect(pressed()).toBe("true");
		store.applyDeviceState({ id: "curtain-bedroom", state: { position: 0, moving: false } });
		expect(pressed()).toBe("false");
		store.applyDeviceState({ id: "curtain-bedroom", state: { position: 10, moving: true } });
		expect(pressed()).toBe("true");
		curtainSwitch().click();
		expect(api.updateDeviceState).toHaveBeenLastCalledWith("curtain-bedroom", { position: 0 });
	});

	it("カーテンのスイッチ:断られたら、スイッチも元に戻して理由を出す", async () => {
		const err = new ApiError(409, "DEVICE_BUSY", "x");
		api.updateDeviceState.mockRejectedValue(err);
		curtainSwitch().click();
		expect(pressed()).toBe("false");
		await flush();
		expect(message.error).toHaveBeenCalledWith(err, "寝室のカーテン");
		expect(state("curtain-bedroom")).toEqual({ position: 100, moving: false });
		expect(pressed()).toBe("true");
	});

	it("カーテンのスイッチ:動作中に逆に押して断られたら、動いている向きに戻す", async () => {
		api.updateDeviceState.mockResolvedValueOnce({ id: "curtain-bedroom", online: true, state: { position: 100, moving: true } });
		curtainSwitch().click(); // 閉める
		await flush();
		api.updateDeviceState.mockRejectedValueOnce(new ApiError(409, "DEVICE_BUSY", "x"));
		curtainSwitch().click(); // 途中で開けようとして断られる
		expect(pressed()).toBe("true");
		await flush();
		expect(pressed()).toBe("false");
	});

	it("照明:動かしている間は画面だけ変え、まとめて1回で送る。指を離したらすぐ送る", async () => {
		openCard("リビングの照明");
		expect(sheet().hidden).toBe(false);
		expect(document.getElementById("sheet-title").textContent).toBe("リビングの照明");
		expect(sheet().textContent).toContain("今はオフです");
		drag(60);
		const range = drag(40);
		expect(sheet().querySelector(".reading__number").textContent).toBe("40");
		expect(api.updateDeviceState).not.toHaveBeenCalled();
		expect(Array.from(timers.pending.values()).map((t) => t.ms)).toEqual([SEND_DELAY_MS]);
		range.dispatchEvent(new Event("change"));
		await flush();
		expect(api.updateDeviceState.mock.calls).toEqual([["light-living", { brightness: 40 }]]);
		expect(timers.pending.size).toBe(0);
		expect(document.querySelector(".range")).toBe(range); // 作り直さない
	});

	it("カーテン:指を離したときに送る。動かしている間は、届いた値でつまみを動かさない", () => {
		openCard("寝室のカーテン");
		const range = drag(30);
		store.applyDeviceState({ id: "curtain-bedroom", state: { position: 90 } });
		expect(range.value).toBe("30");
		expect(api.updateDeviceState).not.toHaveBeenCalled();
		range.dispatchEvent(new Event("change"));
		expect(api.updateDeviceState).toHaveBeenCalledWith("curtain-bedroom", { position: 30 });
		expect(range.value).toBe("90"); // 離したあとは実際の開き具合
		expect(sheet().textContent).toContain("動作中");
	});

	it("エアコン:温度は 0.5℃ ずつまとめて送り、モードはすぐ送る。端では押せない", async () => {
		openCard("リビングのエアコン");
		byLabel("設定温度を上げる").click();
		byLabel("設定温度を上げる").click();
		expect(sheet().querySelector(".reading__number").textContent).toBe("27.0");
		timers.fire();
		await flush();
		expect(api.updateDeviceState.mock.calls).toEqual([["ac-living", { target_temp: 27 }]]);
		const heat = Array.from(sheet().querySelectorAll(".mode")).find((b) => b.textContent === "暖房");
		heat.click();
		expect(api.updateDeviceState).toHaveBeenLastCalledWith("ac-living", { mode: "heat" });
		expect(heat.getAttribute("aria-pressed")).toBe("true");
		store.applyDeviceState({ id: "ac-living", state: { target_temp: 30 } });
		expect(byLabel("設定温度を上げる").disabled).toBe(true);
		expect(byLabel("設定温度を下げる").disabled).toBe(false);
	});

	it("送っている間に続けて操作しても、古い結果で画面が戻らない", async () => {
		api.updateDeviceState.mockResolvedValue({ id: "ac-living", online: true, state: { target_temp: 26.5 } });
		openCard("リビングのエアコン");
		byLabel("設定温度を上げる").click();
		timers.fire(); // 26.5 を送った
		byLabel("設定温度を上げる").click(); // 返事の前に 27.0 にした
		await flush();
		expect(state("ac-living").target_temp).toBe(27);
	});

	it("「閉じる」・背景・Esc で閉じ、送っていない変更を送り、押したカードに戻る", () => {
		openCard("リビングの照明");
		expect(document.getElementById("devices").hasAttribute("inert")).toBe(true);
		drag(20);
		document.querySelector(".sheet__close").click();
		expect(sheet().hidden).toBe(true);
		expect(api.updateDeviceState).toHaveBeenCalledWith("light-living", { brightness: 20 });
		expect(document.activeElement).toBe(byLabel("リビングの照明を細かく操作する"));
		expect(document.getElementById("devices").hasAttribute("inert")).toBe(false);
		openCard("リビングの照明");
		document.querySelector(".sheet__backdrop").click();
		expect(sheet().hidden).toBe(true);
		openCard("リビングの照明");
		document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }));
		expect(sheet().hidden).toBe(true);
	});

	it("開いている家電がオフラインになったら、閉じて知らせる。オフラインの家電は開けない", () => {
		openCard("寝室のカーテン");
		store.applyDeviceState({ id: "curtain-bedroom", state: {}, online: false });
		expect(sheet().hidden).toBe(true);
		expect(message.show).toHaveBeenCalledWith("寝室のカーテンに接続できません", "error");
		expect(byLabel("寝室のカーテンを細かく操作する").disabled).toBe(true);
		expect(curtainSwitch().disabled).toBe(true);
	});

	it("カードの明るさ:まとめて送り、指を離したらすぐ送る。オフでも電源は入れない", async () => {
		const bar = byLabel("リビングの照明の明るさ");
		expect([bar.min, bar.max, bar.step]).toEqual(["10", "100", "10"]);
		[60, 40].forEach((v) => {
			bar.value = String(v);
			bar.dispatchEvent(new Event("input"));
		});
		expect(bar.closest(".device").textContent).toContain("明るさ 40%");
		expect(api.updateDeviceState).not.toHaveBeenCalled();
		bar.dispatchEvent(new Event("change"));
		await flush();
		expect(api.updateDeviceState.mock.calls).toEqual([["light-living", { brightness: 40 }]]);
		expect(state("light-living").power).toBe(false);
		expect(byLabel("リビングの照明の明るさ")).toBe(bar); // 作り直さない
	});

	it("カードの設定温度:まとめて送る。オフのときと範囲の端では押せない", async () => {
		const plus = byLabel("リビングのエアコンの設定温度を上げる");
		const minus = byLabel("リビングのエアコンの設定温度を下げる");
		expect([plus.disabled, minus.disabled]).toEqual([true, true]);
		store.applyDeviceState({ id: "ac-living", state: { power: true } });
		plus.click();
		plus.click();
		expect(plus.closest(".device").querySelector(".device__value").textContent).toBe("27.0°");
		timers.fire();
		await flush();
		expect(api.updateDeviceState.mock.calls).toEqual([["ac-living", { target_temp: 27 }]]);
		store.applyDeviceState({ id: "ac-living", state: { target_temp: 16 } });
		expect([plus.disabled, minus.disabled]).toEqual([false, true]);
	});

	it("カードの開き具合:指を離したときに1回だけ送る。動かしている間は、届いた値でつまみを動かさない", () => {
		const bar = byLabel("寝室のカーテンの開き具合");
		bar.value = "30";
		bar.dispatchEvent(new Event("input"));
		expect(bar.closest(".device").querySelector(".device__value").textContent).toBe("30%");
		store.applyDeviceState({ id: "curtain-bedroom", state: { position: 90 } });
		expect(bar.value).toBe("30");
		expect(api.updateDeviceState).not.toHaveBeenCalled();
		bar.dispatchEvent(new Event("change"));
		expect(api.updateDeviceState.mock.calls).toEqual([["curtain-bedroom", { position: 30 }]]);
		expect(bar.value).toBe("90");
		store.applyDeviceState({ id: "curtain-bedroom", state: {}, online: false });
		expect(bar.disabled).toBe(true);
	});

	it("ドアホンは表示だけ", () => {
		const row = root.querySelector(".hue-doorbell");
		expect(row.querySelectorAll("button")).toHaveLength(0);
	});

	it("ドアホンが鳴ったら来客の表示にし、「確認」か時間切れで戻す", () => {
		const row = root.querySelector(".hue-doorbell");
		const ring = (at) => store.applyDeviceState({ id: "doorbell-living", state: { last_ring_at: at } });
		ring("2026-12-17T18:00:00+09:00");
		expect(row.classList.contains("is-ringing")).toBe(true);
		expect(row.textContent).toContain("玄関に来客です");
		expect(Array.from(timers.pending.values()).map((t) => t.ms)).toEqual([RING_MS]);
		row.querySelector("button").click();
		expect(row.classList.contains("is-ringing")).toBe(false);
		expect(row.textContent).toContain("最後の呼び出し");
		expect(timers.pending.size).toBe(0);
		ring("2026-12-17T18:00:00+09:00"); // 同じ呼び出しでは出さない
		expect(row.classList.contains("is-ringing")).toBe(false);
		ring("2026-12-17T18:05:00+09:00");
		expect(row.classList.contains("is-ringing")).toBe(true);
		timers.fire();
		expect(row.classList.contains("is-ringing")).toBe(false);
		expect(row.querySelectorAll("button")).toHaveLength(0);
	});

	it("画面を開いたとき:鳴った直後なら来客の表示にし、前の呼び出しなら出さない", () => {
		const shown = (at) => {
			loadRemoteDom();
			const list = devices();
			list[3].state.last_ring_at = at;
			store = createStore();
			store.setRooms(ROOMS);
			store.setDevices(list);
			createDevicesPanel(document, { api, store, message, timers, nav: {} }).render();
			return document.querySelector(".is-ringing") !== null;
		};
		expect(shown(new Date().toISOString())).toBe(true);
		expect(shown(new Date(Date.now() - RING_MS * 2).toISOString())).toBe(false);
	});

	it("シーンを実行したら、押したボタンを少しの間だけ白くする", async () => {
		const b = root.querySelector(".scene-button");
		b.click();
		await flush();
		expect(b.classList.contains("is-done")).toBe(true);
		timers.fire();
		expect(b.classList.contains("is-done")).toBe(false);
	});
});

describe("スマホの共通部品", () => {
	it("画面下部のメッセージは数秒で消える。VALIDATION_ERROR は出さない", () => {
		const timers = fakeTimers();
		const m = createMessage(document, timers);
		const node = document.getElementById("message");
		m.error(new ApiError(500, "INTERNAL_ERROR", "x"));
		expect(node.hidden).toBe(false);
		expect(node.className).toContain("message--error");
		expect(Array.from(timers.pending.values())[0].ms).toBe(MESSAGE_MS);
		timers.fire();
		expect(node.hidden).toBe(true);
		const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
		m.error(new ApiError(422, "VALIDATION_ERROR", "x"));
		expect(node.hidden).toBe(true);
		expect(warn).toHaveBeenCalled();
		m.show("");
		expect(node.hidden).toBe(true);
	});

	it("接続エラーの帯:通信できないときだけ出し、30秒ごとに再試行し、戻ったら読み込み直す", async () => {
		const timers = fakeTimers();
		let up = false;
		const api = {
			health: async () => {
				if (!up) {
					throw new ApiError(0, "NETWORK_ERROR", "x");
				}
			},
		};
		const recovered = vi.fn();
		const banner = createBanner(document, api, { timers, onRecovered: recovered });
		await banner.check();
		expect(banner.isShown()).toBe(true);
		expect(Array.from(timers.pending.values())[0].ms).toBe(RETRY_INTERVAL_MS);
		up = true;
		await Array.from(timers.pending.values())[0].fn();
		expect(banner.isShown()).toBe(false);
		expect(recovered).toHaveBeenCalledTimes(1);
		expect(timers.pending.size).toBe(0);
		await banner.check(); // 出ていなければ読み込み直さない
		expect(recovered).toHaveBeenCalledTimes(1);
	});

	it("接続エラーの帯:サーバのエラーでは出さない", async () => {
		const banner = createBanner(document, { health: async () => Promise.reject(new ApiError(500, "INTERNAL_ERROR", "x")) }, { timers: fakeTimers() });
		await banner.check();
		expect(banner.isShown()).toBe(false);
	});

	it("手応え:光らせて振動させる。振動できない端末でも動く", () => {
		const b = document.createElement("button");
		const nav = { vibrate: vi.fn() };
		feedback(b, nav);
		expect(b.classList.contains("is-flash")).toBe(true);
		expect(nav.vibrate).toHaveBeenCalledWith(15);
		expect(() => feedback(null, {})).not.toThrow();
	});
});
