// cloud モードの接続(SC-11〜13。設計書 5.6)のテスト
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "../../web/shared/js/api.js";
import { createDeviceAuth, formatCode, noticeText, POLL_SEC, restText } from "../../web/shared/js/device-auth.js";
import { createClientsScreen, expiryText, REFRESH_MS } from "../../web/remote/js/clients.js";
import { createLoginScreen, loginErrorMessage } from "../../web/remote/js/login.js";
import { createConnectScreen } from "../../web/tv/js/screens/connect.js";

const flush = () => new Promise((r) => setTimeout(r, 0));

function loadDom(page) {
	const html = readFileSync(resolve(process.cwd(), `web/${page}/index.html`), "utf8");
	document.body.innerHTML = html.match(/<body>([\s\S]*)<\/body>/)[1].replace(/<script[\s\S]*?<\/script>/g, "");
}

/** 1秒ごとのタイマーを、秒数を指定して進める */
function clock() {
	const c = { time: 0, fn: null };
	c.timers = {
		setInterval: (fn) => {
			c.fn = fn;
			return 1;
		},
		clearInterval: () => (c.fn = null),
	};
	c.now = () => c.time;
	c.wait = async (sec) => {
		for (let i = 0; i < sec && c.fn; i++) {
			c.time += 1000;
			c.fn();
			await flush();
		}
	};
	return c;
}

/** コードを順に発行し、決めた状態を返す API */
function authApi(c, statuses, client) {
	let n = 0;
	return {
		startDeviceAuth: vi.fn(async () => {
			n += 1;
			return { user_code: "12345" + n, device_code: "secret" + n, expires_at: new Date(c.time + 600000).toISOString(), interval: 5 };
		}),
		pollDeviceAuth: vi.fn(async () => {
			const s = statuses.shift() || "pending";
			if (s instanceof Error) {
				throw s;
			}
			return { status: s };
		}),
		getSession: vi.fn(async () => ({ mode: "cloud", client: client === undefined ? { id: "c" } : client })),
	};
}

describe("コードを出して承認を待つ", () => {
	function setup(statuses, client) {
		const c = clock();
		const api = authApi(c, statuses, client);
		const log = [];
		const auth = createDeviceAuth({
			api,
			kind: "tv",
			timers: c.timers,
			now: c.now,
			onCode: (v) => log.push(v),
			onRest: () => {},
			onNotice: (v) => log.push("notice:" + v),
			onConnected: () => log.push("connected"),
		});
		auth.start();
		return { c, api, log, auth };
	}

	it("5秒ごとに確かめ、承認されたらやめる", async () => {
		const { c, api, log } = setup(["pending", "approved"]);
		await c.wait(POLL_SEC * 2);
		expect(api.pollDeviceAuth).toHaveBeenCalledWith("secret1");
		expect(log).toEqual(["123451", "notice:", "connected"]);
		expect(c.fn).toBeNull();
	});

	it("期限切れ・拒否なら、新しいコードに変える", async () => {
		const { c, log } = setup(["expired", "denied"]);
		await c.wait(POLL_SEC * 2);
		expect(log).toEqual(["123451", "123452", "notice:denied", "123453"]);
	});

	it("通信できない間も続ける。最初のコードを取れなかったときも取り直す", async () => {
		const down = new ApiError(0, "NETWORK_ERROR", "x");
		const { c, log } = setup([down, "approved"]);
		await c.wait(POLL_SEC * 2);
		expect(log).toEqual(["123451", "notice:offline", "connected"]);

		const c2 = clock();
		const api = authApi(c2, []);
		const start = api.startDeviceAuth.getMockImplementation();
		api.startDeviceAuth.mockRejectedValueOnce(down).mockImplementation(start);
		const codes = [];
		createDeviceAuth({ api, kind: "tv", timers: c2.timers, now: c2.now, onCode: (v) => codes.push(v), onRest: () => {}, onNotice: () => {}, onConnected: () => {} }).start();
		await c2.wait(POLL_SEC);
		expect(codes).toEqual(["123451"]);
	});

	it("承認されても Cookie が残らないブラウザでは、理由を出して止まる", async () => {
		const { c, log } = setup(["approved"], null);
		await c.wait(POLL_SEC);
		expect(log).toContain("notice:no-cookie");
		expect(c.fn).toBeNull();
	});

	it("文言", () => {
		expect(formatCode("123456")).toBe("123 456");
		expect(restText(65)).toBe("残り 1:05");
		expect(["denied", "offline", "no-cookie"].every((k) => noticeText(k))).toBe(true);
		expect(noticeText("")).toBe("");
	});
});

describe("SC-11 テレビの接続コード", () => {
	it("コード・URL・残り時間を出し、つながったら隠す", async () => {
		loadDom("tv");
		const c = clock();
		const onConnected = vi.fn();
		const screen = createConnectScreen(document, { api: authApi(c, ["approved"]), url: "https://example.test/remote/", onConnected, timers: c.timers, now: c.now });
		const root = document.getElementById("connect");
		screen.show();
		await flush();
		expect(root.hidden).toBe(false);
		expect(root.textContent).toContain("https://example.test/remote/");
		expect(root.querySelector(".connect__code").textContent).toBe("123 451");
		expect(root.querySelector(".connect__rest").textContent).toBe("残り 10:00");
		await c.wait(POLL_SEC);
		expect(onConnected).toHaveBeenCalledTimes(1);
		expect(root.hidden).toBe(true);
	});
});

describe("SC-12 スマホのログイン", () => {
	function setup(login) {
		loadDom("remote");
		const c = clock();
		const onConnected = vi.fn();
		const api = Object.assign(authApi(c, ["approved"]), { login: vi.fn(login) });
		const screen = createLoginScreen(document, { api, onConnected, timers: c.timers, now: c.now });
		screen.show("接続が切れました");
		return { c, api, onConnected, screen, root: document.getElementById("login"), input: document.getElementById("passphrase") };
	}

	it("合言葉でつながる。入力は残さない", async () => {
		const { api, onConnected, root, input, screen } = setup(async () => null);
		expect(root.querySelector(".login__notice").textContent).toBe("接続が切れました");
		await screen.login(); // 空なら送らない
		expect(api.login).not.toHaveBeenCalled();
		input.value = "words";
		root.querySelector("form").dispatchEvent(new Event("submit", { cancelable: true }));
		await flush();
		expect(api.login).toHaveBeenCalledWith("words");
		expect(input.value).toBe("");
		expect(onConnected).toHaveBeenCalled();
		expect(root.hidden).toBe(true);
	});

	it("違うときは理由を出し、もう一度送れる", async () => {
		const { root, input, screen } = setup(async () => {
			throw new ApiError(422, "LOGIN_FAILED", "x");
		});
		input.value = "wrong";
		await screen.login();
		expect(root.querySelector(".login__error").textContent).toBe("合言葉が違います");
		expect(root.querySelector("button[type=submit]").disabled).toBe(false);
		expect(loginErrorMessage(new ApiError(429, "RATE_LIMITED", "x"))).toContain("しばらく");
		expect(loginErrorMessage(new ApiError(0, "NETWORK_ERROR", "x"))).toContain("接続できません");
		expect(loginErrorMessage(new ApiError(500, "INTERNAL_ERROR", "x"))).toBeTruthy();
	});

	it("コードを出して承認してもらう。合言葉の入力にも戻れる", async () => {
		const { c, api, onConnected, root } = setup();
		const ask = root.querySelector(".login__ask");
		ask.click();
		await flush();
		expect(api.startDeviceAuth).toHaveBeenCalledWith("phone");
		expect(root.querySelector("form").hidden).toBe(true);
		expect(root.querySelector(".login__code").textContent).toBe("123 451");
		ask.click();
		expect(root.querySelector("form").hidden).toBe(false);
		expect(c.fn).toBeNull();
		ask.click();
		await flush();
		await c.wait(POLL_SEC);
		expect(onConnected).toHaveBeenCalledTimes(1);
	});
});

describe("SC-13 端末の管理", () => {
	const ME = { id: "me", name: "持ち主のスマホ", kind: "phone", role: "owner", expires_at: null };
	const TV = { id: "tv", name: "<b>居間</b>", kind: "tv", role: "member", expires_at: "2026-12-17T18:00:00+09:00" };
	let message;
	let root;

	function setup(overrides, client = ME) {
		loadDom("remote");
		message = { show: vi.fn(), error: vi.fn() };
		const api = Object.assign(
			{
				getPairedClients: vi.fn(async () => [TV, ME]),
				lookupDeviceAuth: vi.fn(async () => ({ kind: "tv", created_at: "2026-12-17T14:05:00+09:00" })),
				decideDeviceAuth: vi.fn(async () => null),
				revokePairedClient: vi.fn(async () => null),
				logout: vi.fn(async () => null),
			},
			overrides,
		);
		const deps = { api, message, onLogout: vi.fn(), confirm: vi.fn(() => true), timers: { setTimeout: vi.fn() }, nav: {} };
		const screen = createClientsScreen(document, deps);
		const open = document.getElementById("clients-open");
		expect(open.hidden).toBe(true); // cloud モードでなければ出さない
		screen.setClient(client);
		expect(open.hidden).toBe(false);
		open.click();
		root = document.getElementById("clients");
		return { api, deps };
	}

	const byText = (text) => Array.from(root.querySelectorAll("button")).find((b) => b.textContent === text);

	async function enterCode(code) {
		const input = root.querySelector(".field__input--pin");
		input.value = code;
		input.dispatchEvent(new Event("input"));
		root.querySelector("form").dispatchEvent(new Event("submit", { cancelable: true }));
		await flush();
	}

	it("コードを確かめ、名前と期間を選んで承認する。テレビは4時間が先に選ばれている", async () => {
		const { api, deps } = setup();
		await enterCode("12");
		expect(api.lookupDeviceAuth).not.toHaveBeenCalled();
		await enterCode("123 456");
		expect(api.lookupDeviceAuth).toHaveBeenCalledWith("123456");
		expect(root.textContent).toContain("テレビを追加しますか");
		expect(root.textContent).toContain("目の前の画面と同じコードのときだけ");
		expect(byText("4時間").getAttribute("aria-pressed")).toBe("true");
		byText("24時間").click();
		byText("承認する").click();
		await flush();
		expect(api.decideDeviceAuth).toHaveBeenCalledWith({ user_code: "123456", approve: true, name: "テレビ", duration: "24h" });
		expect(message.show).toHaveBeenCalledWith("承認しました。まもなくつながります");
		expect(deps.timers.setTimeout).toHaveBeenCalledWith(expect.any(Function), REFRESH_MS);
		expect(root.querySelector("form")).not.toBeNull(); // 次の端末を追加できる
	});

	it("スマホは「解除するまで」が先に選ばれている。拒否もできる", async () => {
		const { api } = setup({ lookupDeviceAuth: vi.fn(async () => ({ kind: "phone", created_at: "2026-12-17T14:05:00+09:00" })) });
		await enterCode("123456");
		expect(byText("解除するまで").getAttribute("aria-pressed")).toBe("true");
		byText("拒否する").click();
		await flush();
		expect(api.decideDeviceAuth.mock.calls[0][0].approve).toBe(false);
		expect(message.show).toHaveBeenCalledWith("拒否しました");
	});

	it("コードの間違い・期限切れの理由を出す", async () => {
		const gone = new ApiError(404, "NOT_FOUND", "x");
		setup({ lookupDeviceAuth: vi.fn(async () => Promise.reject(gone)) });
		await enterCode("123456");
		expect(root.querySelector(".clients__error").textContent).toBe("コードが違うか、期限が切れています");
		setup({ decideDeviceAuth: vi.fn(async () => Promise.reject(gone)) });
		await enterCode("123456");
		byText("承認する").click();
		await flush();
		expect(message.show).toHaveBeenCalledWith(expect.stringContaining("期限が切れました"), "error");
		const err = new ApiError(500, "INTERNAL_ERROR", "x");
		setup({ decideDeviceAuth: vi.fn(async () => Promise.reject(err)) });
		await enterCode("123456");
		byText("承認する").click();
		await flush();
		expect(message.error).toHaveBeenCalledWith(err);
		expect(byText("承認する").disabled).toBe(false);
	});

	it("一覧から解除する。名前は文字として出し、自分の行には解除を出さない", async () => {
		const { api, deps } = setup();
		await flush();
		const rows = root.querySelectorAll(".client");
		expect(rows[0].querySelector(".client__name").textContent).toBe("<b>居間</b>");
		expect(rows[0].textContent).toContain("テレビ・" + expiryText(TV.expires_at));
		expect(rows[1].querySelector("button")).toBeNull();
		deps.confirm.mockReturnValueOnce(false);
		rows[0].querySelector("button").click();
		expect(api.revokePairedClient).not.toHaveBeenCalled();
		rows[0].querySelector("button").click();
		await flush();
		expect(api.revokePairedClient).toHaveBeenCalledWith("tv");
	});

	it("承認された端末には、自分の接続の解除だけを出す", async () => {
		const { api, deps } = setup({}, { id: "p", name: "家族", kind: "phone", role: "member", expires_at: null });
		expect(api.getPairedClients).not.toHaveBeenCalled();
		expect(root.querySelector("form")).toBeNull();
		expect(root.textContent).toContain("「家族」");
		byText("この端末の接続を解除").click();
		await flush();
		expect(deps.onLogout).toHaveBeenCalled();
		root.querySelector(".clients__close").click();
		expect(root.hidden).toBe(true);
		expect(document.getElementById("devices").hidden).toBe(false);
	});
});
