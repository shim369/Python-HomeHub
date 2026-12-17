// スマホ画面(SC-09・SC-10)のテスト
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../web/shared/js/api.js";
import { createStore } from "../../web/shared/js/store.js";
import { viewOf } from "../../web/shared/js/looks.js";
import { createDevicesPanel } from "../../web/remote/js/devices.js";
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

	it("部屋ごとに並べ、電源のある家電だけ ON/OFF ボタンを出す", () => {
		const { root } = setup();
		expect(Array.from(root.querySelectorAll(".panel__title")).map((h) => h.textContent)).toEqual(["リビング", "寝室", "シーン"]);
		expect(root.querySelectorAll(".power")).toHaveLength(2); // 照明・エアコン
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
		expect(row.querySelector(".device__name").textContent).toBe("照明"); // 部屋名は見出しにあるので省く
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
		expect(root.querySelector(".panel--scenes")).toBeNull();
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
