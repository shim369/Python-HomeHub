// スマホ画面(SC-09・SC-10)のテスト
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../web/shared/js/api.js";
import { createStore } from "../../web/shared/js/store.js";
import { createDevicesTab, statusText } from "../../web/remote/js/devices.js";
import { createPairScreen, createTokenStore, pairErrorMessage, TOKEN_KEY } from "../../web/remote/js/pair.js";
import { createPcTab, VOLUME_SEND_INTERVAL_MS } from "../../web/remote/js/pc.js";
import { createBanner, createConfirm, createMessage, feedback, MESSAGE_MS, RETRY_INTERVAL_MS } from "../../web/remote/js/ui.js";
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

describe("SC-09 PC タブ", () => {
	function setup(apiOverrides) {
		const timers = fakeTimers();
		const nav = { vibrate: vi.fn() };
		const dialog = { confirm: vi.fn(async () => true) };
		const api = Object.assign(
			{
				updateDeviceState: vi.fn(async () => ({})),
				runCommand: vi.fn(async () => ({ accepted: true })),
				getApps: vi.fn(async () => [
					{ id: "keynote", name: "Keynote" },
					{ id: "preview", name: "プレビュー" },
				]),
			},
			apiOverrides,
		);
		const tab = createPcTab(document, { api, store, message, dialog, timers, nav });
		tab.update();
		const root = document.getElementById("tab-pc");
		const volume = root.querySelector(".volume__input");
		const slide = (value) => {
			volume.value = String(value);
			volume.dispatchEvent(new Event("input"));
		};
		return { tab, api, timers, nav, dialog, root, volume, slide };
	}

	it("PC 名・接続状態・CPU・メモリ・音量を出し、SSE で更新する", () => {
		const { root } = setup();
		expect(root.querySelector(".pc__name").textContent).toBe("書斎のPC");
		expect(root.querySelector(".pc__status").textContent).toBe("接続中");
		expect(root.querySelector(".meter__value").textContent).toBe("12.5%");
		expect(root.querySelector(".volume__value").textContent).toBe("40");
		store.applyDeviceState({ id: "pc-study", state: { cpu_percent: 30 } });
		expect(root.querySelector(".meter__value").textContent).toBe("30.0%");
	});

	it("音量:動かし始めにすぐ送り、動かしている間は 0.3 秒ごと、指を離したら最後の値を送る", () => {
		const { api, timers, slide, volume } = setup();
		slide(45);
		expect(api.updateDeviceState).toHaveBeenLastCalledWith("pc-study", { volume: 45 });
		slide(50);
		slide(55);
		expect(api.updateDeviceState).toHaveBeenCalledTimes(1); // 0.3 秒たつまでは送らない
		expect(Array.from(timers.pending.values())[0].ms).toBe(VOLUME_SEND_INTERVAL_MS);
		timers.fire();
		expect(api.updateDeviceState).toHaveBeenLastCalledWith("pc-study", { volume: 55 });
		slide(60);
		volume.dispatchEvent(new Event("change"));
		expect(api.updateDeviceState).toHaveBeenLastCalledWith("pc-study", { volume: 60 });
		expect(api.updateDeviceState).toHaveBeenCalledTimes(3);
		expect(timers.pending.size).toBe(0);
	});

	it("音量:動かしている間は、SSE の値でつまみを戻さない", () => {
		const { slide, volume } = setup();
		slide(80);
		store.applyDeviceState({ id: "pc-study", state: { volume: 40 } });
		expect(volume.value).toBe("80");
	});

	it("音量:送れなかったら動かす前の値に戻す", async () => {
		const { slide, volume } = setup({
			updateDeviceState: async () => {
				throw new ApiError(503, "PC_CONTROL_UNAVAILABLE", "x");
			},
		});
		slide(90);
		volume.dispatchEvent(new Event("change"));
		await flush();
		expect(store.findDevice("pc-study").state.volume).toBe(40);
		expect(volume.value).toBe("40");
		expect(message.error).toHaveBeenCalled();
	});

	it("ミュート:先に表示を変え、失敗したら戻す", async () => {
		const { root, nav } = setup({
			updateDeviceState: async () => {
				throw new ApiError(500, "INTERNAL_ERROR", "x");
			},
		});
		const mute = root.querySelector(".toggle");
		mute.click();
		expect(mute.getAttribute("aria-pressed")).toBe("true");
		expect(nav.vibrate).toHaveBeenCalled();
		await flush();
		expect(mute.getAttribute("aria-pressed")).toBe("false");
	});

	it("プレゼン:前へ・次へ・終了を API-10 で送る", () => {
		const { api, root } = setup();
		root.querySelectorAll(".slide-button")[0].click();
		root.querySelectorAll(".slide-button")[1].click();
		root.querySelector(".slide-end").click();
		expect(api.runCommand.mock.calls.map((c) => c[1])).toEqual(["slide_prev", "slide_next", "slide_end"]);
	});

	it("アプリ:API-14 の一覧を出し、タップで起動する", async () => {
		const { api, root } = setup();
		await flush();
		const buttons = root.querySelectorAll(".app-button");
		expect(Array.from(buttons).map((b) => b.textContent)).toEqual(["Keynote", "プレビュー"]);
		buttons[0].click();
		expect(api.runCommand).toHaveBeenCalledWith("pc-study", "app_launch", { app_id: "keynote" });
		await flush();
		expect(message.show).toHaveBeenCalledWith("Keynoteを起動しました");
		expect(api.getApps).toHaveBeenCalledTimes(1); // 描き直しても取り直さない
	});

	it("スリープ:確認で「実行」のときだけ送る(SEC-06)", async () => {
		const { api, dialog, tab } = setup();
		dialog.confirm.mockResolvedValueOnce(false);
		await tab.sleep(null);
		expect(api.runCommand).not.toHaveBeenCalled();
		await tab.sleep(null);
		expect(api.runCommand).toHaveBeenCalledWith("pc-study", "sleep", {});
	});

	it("コマンドの失敗は 8.1 で知らせる", async () => {
		const err = new ApiError(429, "RATE_LIMITED", "x");
		const { tab } = setup({
			runCommand: async () => {
				throw err;
			},
		});
		await tab.command(null, "slide_next", {});
		expect(message.error).toHaveBeenCalledWith(err, "書斎のPC");
	});

	it("Mac がネットワークにつながっていなければ「ネットワーク切断」。操作はできる(#51)", () => {
		const { root } = setup();
		store.applyDeviceState({ id: "pc-study", state: { network: false } });
		expect(root.querySelector(".pc__status").textContent).toBe("ネットワーク切断");
		expect(root.querySelector(".toggle").disabled).toBe(false);
		store.applyDeviceState({ id: "pc-study", state: { network: true } });
		expect(root.querySelector(".pc__status").textContent).toBe("接続中");
	});

	it("オフラインなら操作できない表示にする", () => {
		const { root } = setup();
		store.applyDeviceState({ id: "pc-study", state: {}, online: false });
		expect(root.querySelector(".pc__status").textContent).toBe("接続できません");
		expect(root.querySelector(".toggle").disabled).toBe(true);
	});

	it("PC で使えない操作は出さない(アクセシビリティの許可がなければスライド送りがない。9.4)", () => {
		const list = devices();
		list.find((d) => d.type === "pc").capabilities = ["volume", "app_launch"];
		store.setDevices(list);
		const { root } = setup();
		const titles = Array.from(root.querySelectorAll(".panel"))
			.filter((p) => !p.hidden)
			.map((p) => p.querySelector(".panel__title").textContent);
		expect(titles).toEqual(["音量", "アプリ"]);
	});

	it("PC がなければその旨を出す", () => {
		store.setDevices(devices().filter((d) => d.type !== "pc"));
		const { root } = setup();
		expect(root.textContent).toContain("PC が登録されていません");
	});
});

describe("SC-09 家電タブ", () => {
	function setup(apiOverrides) {
		const api = Object.assign({ updateDeviceState: vi.fn(async () => ({})), runScene: vi.fn(async () => ({})) }, apiOverrides);
		const tab = createDevicesTab(document, { api, store, message, nav: { vibrate: () => {} } });
		tab.render();
		return { tab, api, root: document.getElementById("tab-devices") };
	}

	it("部屋ごとに並べ、電源のある家電だけ ON/OFF ボタンを出す", () => {
		const { root } = setup();
		expect(Array.from(root.querySelectorAll(".panel__title")).map((h) => h.textContent)).toEqual(["リビング", "寝室", "書斎", "シーン"]);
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

	it("PC の CPU・メモリの更新では描き直さない", () => {
		const { root } = setup();
		const before = root.firstChild;
		store.applyDeviceState({ id: "pc-study", state: { cpu_percent: 50 } });
		expect(root.firstChild).toBe(before);
		store.applyDeviceState({ id: "light-living", state: { power: true } });
		expect(root.firstChild).not.toBe(before);
	});

	it("状態を短い文字にする", () => {
		const list = devices();
		expect(list.map(statusText)).toEqual(["OFF", "OFF · 室温 27.5℃", "開き具合 100%", "待機中", "オンライン"]);
		expect(statusText({ type: "light", online: true, state: { power: true, brightness: 30 } })).toBe("ON · 明るさ 30%");
		expect(statusText({ type: "aircon", online: true, state: { power: true, target_temp: 26 } })).toBe("ON · 26.0℃");
		expect(statusText({ type: "curtain", online: true, state: { moving: true } })).toBe("動作中");
		expect(statusText({ type: "light", online: false, state: {} })).toBe("接続できません");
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

	it("確認ダイアログ:「実行」で true、「やめる」で false。続けて出すと前のものは false", async () => {
		const c = createConfirm(document);
		const first = c.confirm({ title: "a" });
		const second = c.confirm({ title: "b", text: "t", yesLabel: "実行" });
		expect(await first).toBe(false);
		document.querySelector(".confirm__button--yes").click();
		expect(await second).toBe(true);
		const third = c.confirm({ title: "c" });
		document.querySelector(".confirm__button").click();
		expect(await third).toBe(false);
		expect(document.getElementById("confirm").hidden).toBe(true);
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
