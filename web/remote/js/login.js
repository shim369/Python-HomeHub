/**
 * SC-12 スマホのログイン(設計書 3.5・5.6。cloud モード)。
 *
 * - 持ち主:合言葉を入れる。つぎからは入力しなくてよい
 * - ほかの人:「持ち主に承認してもらう」を押すとコードが出る。持ち主が承認すると使える
 */

import { createDeviceAuth, formatCode, noticeText, restText } from "../../shared/js/device-auth.js";
import { errorMessage } from "./ui.js";

/** ログインの失敗の文言(8.1) */
export function loginErrorMessage(err) {
	switch (err && err.code) {
		case "LOGIN_FAILED":
			return "合言葉が違います";
		case "RATE_LIMITED":
			return "間違いが続いたため、しばらくログインできません。時間をおいてお試しください";
		case "NETWORK_ERROR":
			return "サーバに接続できません";
		default:
			return errorMessage(err);
	}
}

/**
 * @param {Document} doc
 * @param {object} deps
 * @param {object} deps.api
 * @param {function()} deps.onConnected つながったとき
 * @param {object} [deps.timers] テスト用
 * @param {function(): number} [deps.now] テスト用
 */
export function createLoginScreen(doc, deps) {
	var root = doc.getElementById("login");
	var form = root.querySelector("form");
	var input = doc.getElementById("passphrase");
	var submit = form.querySelector("button[type=submit]");
	var error = root.querySelector(".login__error");
	var notice = root.querySelector(".login__notice");
	var ask = root.querySelector(".login__ask");
	var waiting = root.querySelector(".login__waiting");
	var sending = false;

	function text(node, value) {
		node.textContent = value || "";
		node.hidden = !value;
	}

	function connected() {
		root.hidden = true;
		deps.onConnected();
	}

	var auth = createDeviceAuth({
		api: deps.api,
		kind: "phone",
		timers: deps.timers,
		now: deps.now,
		onCode: function (value) {
			waiting.querySelector(".login__code").textContent = formatCode(value);
		},
		onRest: function (sec) {
			waiting.querySelector(".login__rest").textContent = restText(sec);
		},
		onNotice: function (kind) {
			text(notice, noticeText(kind));
		},
		onConnected: connected,
	});

	/** コードを待つ表示と、合言葉の入力を切り替える */
	function showWaiting(on) {
		form.hidden = on;
		waiting.hidden = !on;
		ask.textContent = on ? "合言葉でログインする" : "持ち主に承認してもらう";
		text(notice, "");
		if (on) {
			auth.start();
		} else {
			auth.stop();
		}
	}

	function login() {
		if (!input.value || sending) {
			return Promise.resolve();
		}
		sending = true;
		submit.disabled = true;
		text(error, "");
		return deps.api.login(input.value).then(
			function () {
				sending = false;
				submit.disabled = false;
				input.value = "";
				connected();
			},
			function (err) {
				sending = false;
				submit.disabled = false;
				text(error, loginErrorMessage(err));
				input.select();
			},
		);
	}

	form.addEventListener("submit", function (event) {
		event.preventDefault();
		login();
	});
	ask.addEventListener("click", function () {
		showWaiting(waiting.hidden);
	});

	return {
		/** @param {string} [message] 上に出す知らせ(「接続が解除されました…」) */
		show: function (message) {
			root.hidden = false;
			showWaiting(false);
			text(error, "");
			text(notice, message);
		},
		login: login,
	};
}
