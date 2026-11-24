/**
 * SC-10 ペアリング(設計書 3.5・5.4・8.1)。
 *
 * TV の設定画面(SC-05)に出た 6 桁の PIN と、端末名(任意)を入れて「接続」を押す。
 * API-16 が返したトークンを localStorage に保存し、以後の API に付ける。
 * PIN が違う・期限切れのときは、PIN の入力欄の下に理由を出す。
 */

import { errorMessage } from "./ui.js";

/** トークンを保存する場所(localStorage のキー) */
export var TOKEN_KEY = "homehub.token";

/**
 * トークンの保存場所。localStorage を使えないとき(プライベートブラウズなど)はメモリだけに持つ。
 * @param {Storage} [storage]
 */
export function createTokenStore(storage) {
	var memory = null;
	return {
		get: function () {
			try {
				return storage.getItem(TOKEN_KEY) || memory;
			} catch (e) {
				return memory;
			}
		},
		set: function (token) {
			memory = token;
			try {
				storage.setItem(TOKEN_KEY, token);
			} catch (e) {
				// 保存できなくても、開いている間は使える
			}
		},
		clear: function () {
			memory = null;
			try {
				storage.removeItem(TOKEN_KEY);
			} catch (e) {
				// 何もしない
			}
		},
	};
}

/**
 * ペアリングの失敗を、入力欄の下に出す文言にする(8.1)。
 * @param {object} err api.js の ApiError
 */
export function pairErrorMessage(err) {
	var code = err && err.code;
	var reason = err && err.details ? err.details.reason : null;
	if (code === "PAIRING_FAILED") {
		if (reason === "mismatch") {
			return "PINが違います";
		}
		if (reason === "too_many_failures") {
			// 8.1 に文言がないため仮(docs/questions.md Q-UI-10)
			return "PINを続けて間違えたため、このPINは使えなくなりました。TVで新しいPINを表示してください";
		}
		return "PINの期限が切れました。TVで新しいPINを表示してください"; // expired・no_pin
	}
	if (code === "NETWORK_ERROR") {
		return "サーバに接続できません。同じWi-Fiにつながっているか確認してください";
	}
	return errorMessage(err);
}

/**
 * ペアリング画面を作る。
 * @param {Document} doc
 * @param {object} deps
 * @param {object} deps.api
 * @param {object} deps.tokens createTokenStore の戻り値
 * @param {function()} deps.onPaired 接続できたとき(SC-09 へ)
 */
export function createPairScreen(doc, deps) {
	var root = doc.getElementById("pair");
	var form = root.querySelector("form");
	var pinInput = form.querySelector("#pin");
	var nameInput = form.querySelector("#client-name");
	var submit = form.querySelector("button[type=submit]");
	var error = root.querySelector(".pair__error");
	var notice = root.querySelector(".pair__notice");
	var sending = false;

	function showError(text) {
		error.textContent = text || "";
		error.hidden = !text;
		pinInput.setAttribute("aria-invalid", text ? "true" : "false");
	}

	// 数字以外は入れさせない(数字キーボードでも、貼り付けで入ることがある)
	pinInput.addEventListener("input", function () {
		var digits = pinInput.value.replace(/\D/g, "").slice(0, 6);
		if (digits !== pinInput.value) {
			pinInput.value = digits;
		}
		submit.disabled = digits.length !== 6 || sending;
	});

	function pair() {
		var pin = pinInput.value;
		if (!/^\d{6}$/.test(pin) || sending) {
			return Promise.resolve(); // 6 桁でなければ送らない(VALIDATION_ERROR は出さない。8.1)
		}
		sending = true;
		submit.disabled = true;
		showError("");
		var name = nameInput.value.trim();
		return deps.api.pair(pin, name || null).then(
			function (res) {
				sending = false;
				deps.tokens.set(res.token);
				pinInput.value = "";
				deps.onPaired(res);
			},
			function (err) {
				sending = false;
				submit.disabled = false;
				showError(pairErrorMessage(err));
				pinInput.select();
			},
		);
	}

	form.addEventListener("submit", function (event) {
		event.preventDefault();
		pair();
	});

	return {
		/**
		 * ペアリング画面を出す。
		 * @param {string} [message] 上に出す知らせ(「接続が解除されました…」)
		 */
		show: function (message) {
			root.hidden = false;
			notice.textContent = message || "";
			notice.hidden = !message;
			showError("");
			submit.disabled = pinInput.value.length !== 6;
		},
		hide: function () {
			root.hidden = true;
		},
		pair: pair,
	};
}
