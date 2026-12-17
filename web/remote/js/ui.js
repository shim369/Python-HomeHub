/**
 * スマホ画面で共通に使う部品(設計書 3.5・8.1)。
 *
 * - 操作したらボタンを一瞬光らせ、対応している端末では短く振動させる(Vibration API)
 * - 失敗したら画面下部に理由を出す(8.1)
 * - サーバに接続できないときは画面上部に帯を出し、30秒ごとに再試行する(8.1)
 */

import { append, clear, el, errorMessage } from "../../shared/js/dom.js";

export { append, clear, el, errorMessage };

/** 画面下部のメッセージを出しておく時間 */
export var MESSAGE_MS = 4000;

/** 接続エラーの帯から自動で再試行する間隔(8.1) */
export var RETRY_INTERVAL_MS = 30 * 1000;

/** ボタンを作る */
export function button(doc, className, label) {
	var b = el(doc, "button", className, label);
	b.type = "button";
	return b;
}

/**
 * つまみを左右に動かす部品(10%ずつ)。カード(devices.js)とパネル(sheet.js)で使う。
 * @param {Document} doc
 * @param {string} className 見た目のクラス
 * @param {string} label 読み上げ用の名前
 * @param {number} min 最小。最大は 100
 * @param {function(number)} onInput 動かしている間
 * @param {function(number)} onChange 指を離したとき
 * @returns {{node: HTMLInputElement, set: function(number)}}
 */
export function slider(doc, className, label, min, onInput, onChange) {
	var max = 100;
	var input = el(doc, "input", className);
	input.type = "range";
	input.min = String(min);
	input.max = String(max);
	input.step = "10";
	input.setAttribute("aria-label", label);
	function set(value) {
		input.value = String(value);
		input.style.setProperty("--fill", String((value - min) / (max - min)));
		input.setAttribute("aria-valuetext", value + "%");
	}
	input.addEventListener("input", function () {
		set(Number(input.value));
		onInput(Number(input.value));
	});
	input.addEventListener("change", function () {
		onChange(Number(input.value));
	});
	return { node: input, set: set };
}

/**
 * 操作した手応え:ボタンを一瞬光らせ、短く振動させる(3.5)。
 * @param {HTMLElement} target
 * @param {Navigator} [nav] テスト用
 */
export function feedback(target, nav) {
	var n = nav || (typeof navigator !== "undefined" ? navigator : null);
	if (target) {
		target.classList.remove("is-flash");
		// 同じボタンを続けて押しても光らせ直すため、いったん外したクラスを次のフレームで付ける
		void target.offsetWidth;
		target.classList.add("is-flash");
	}
	if (n && typeof n.vibrate === "function") {
		n.vibrate(15);
	}
}

/**
 * 画面下部のメッセージ(8.1「スマホは画面下部」)。
 * @param {Document} doc
 * @param {object} [timers] setTimeout・clearTimeout の代わり(テスト用)
 */
export function createMessage(doc, timers) {
	var t = timers || window;
	var node = doc.getElementById("message");
	var timer = null;
	function hide() {
		node.hidden = true;
		node.textContent = "";
	}
	return {
		/** 文言を出す。kind が "error" なら赤い表示 */
		show: function (text, kind) {
			if (!text) {
				return;
			}
			node.textContent = text;
			node.className = "message" + (kind === "error" ? " message--error" : "");
			node.hidden = false;
			if (timer) {
				t.clearTimeout(timer);
			}
			timer = t.setTimeout(hide, MESSAGE_MS);
		},
		/** API のエラーを 8.1 の文言で出す(VALIDATION_ERROR は出さない) */
		error: function (err, name) {
			var text = errorMessage(err, name);
			if (text) {
				this.show(text, "error");
			} else {
				console.warn("[remote]", err);
			}
		},
		hide: hide,
	};
}

/**
 * 画面上部の「サーバに接続できません」の帯(8.1)。
 * @param {Document} doc
 * @param {object} api
 * @param {object} [options]
 * @param {function()} [options.onRecovered] つながったとき(読み込み直す)
 * @param {object} [options.timers] setInterval・clearInterval の代わり(テスト用)
 */
export function createBanner(doc, api, options) {
	var opts = options || {};
	var timers = opts.timers || window;
	var node = doc.getElementById("banner");
	var timer = null;

	function hide() {
		node.hidden = true;
		if (timer) {
			timers.clearInterval(timer);
			timer = null;
		}
	}

	function show() {
		node.hidden = false;
		if (!timer) {
			timer = timers.setInterval(retry, RETRY_INTERVAL_MS);
		}
	}

	/** API-13 でサーバが動いているか確かめる。通信できないときだけ帯を出す */
	function check() {
		return api.health().then(
			function () {
				var wasShown = !node.hidden;
				hide();
				if (wasShown && opts.onRecovered) {
					opts.onRecovered();
				}
			},
			function (err) {
				if (err && err.code === "NETWORK_ERROR") {
					show();
				}
			},
		);
	}

	function retry() {
		return check();
	}

	return { show: show, hide: hide, check: check, isShown: function () {
		return !node.hidden;
	} };
}
