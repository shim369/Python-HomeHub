/**
 * TV 画面で共通に使う小さな部品(要素・エラーの文言・トースト)。アイコンは shared/js/looks.js。
 *
 * - 外から来た文字は textContent で入れる。innerHTML は使わない(SEC-07)
 * - エラーの文言は 8.1 の表のとおり
 */

import { append, clear, el, errorMessage } from "../../shared/js/dom.js";
import { ICONS, icon } from "../../shared/js/looks.js";

export { append, clear, el, errorMessage, ICONS, icon };

/** エアコンのモード(7.1)の表示名 */
export var AIRCON_MODES = { cool: "冷房", heat: "暖房", dry: "除湿", auto: "自動" };

/** 小数1桁(26.0) */
export function fmt1(n) {
	return Number(n).toFixed(1);
}

function pad2(n) {
	return (n < 10 ? "0" : "") + n;
}

/** 「09:05」 */
export function hhmm(date) {
	return pad2(date.getHours()) + ":" + pad2(date.getMinutes());
}

/** 「11月24日 09:05」 */
export function dateTime(date) {
	return date.getMonth() + 1 + "月" + date.getDate() + "日 " + hhmm(date);
}

/** ボタンを作る。data-hint は操作ガイドの「OK ○○」 */
export function button(doc, className, label, hint) {
	var b = el(doc, "button", className, label);
	b.type = "button";
	if (hint) {
		b.setAttribute("data-hint", hint);
	}
	return b;
}

// ---------------------------------------------------------------- トースト(8.1)

var toastTimer = null;

/** トースト(画面下の短い知らせ。8.1)を出す。ms たったら消える */
export function showToast(doc, message, ms) {
	var toast = doc.getElementById("toast");
	if (!toast || !message) {
		return;
	}
	toast.textContent = message;
	toast.classList.add("is-visible");
	if (toastTimer) {
		clearTimeout(toastTimer);
	}
	toastTimer = setTimeout(function () {
		toast.classList.remove("is-visible");
	}, ms || 3000);
}

/** API のエラーをトーストで知らせる。VALIDATION_ERROR はコンソールだけ(8.1・8.4) */
export function toastError(doc, error, name) {
	var message = errorMessage(error, name);
	if (message) {
		showToast(doc, message);
	} else {
		console.warn("[TV]", error);
	}
}

// ---------------------------------------------------------------- 状態の変更の説明

/** 1つの家電の変更内容を、短い日本語にする(シーンの中身・確認ダイアログ。SC-03・SC-06) */
export function describeChanges(changes) {
	var parts = [];
	Object.keys(changes).forEach(function (key) {
		var v = changes[key];
		if (key === "power") {
			parts.push(v ? "ON" : "OFF");
		} else if (key === "brightness") {
			parts.push("明るさ" + v + "%");
		} else if (key === "mode") {
			parts.push(AIRCON_MODES[v] || v);
		} else if (key === "target_temp") {
			parts.push(fmt1(v) + "℃");
		} else if (key === "position") {
			parts.push(v === 0 ? "閉める" : v === 100 ? "開ける" : "開き具合" + v + "%");
		} else {
			parts.push(key + "=" + v);
		}
	});
	return parts.join("・");
}

/** 操作ガイドの「OK ○○」を、フォーカス中の要素の data-hint に合わせる(3.3) */
export function showHint(doc, element) {
	var hint = doc.querySelector(".hint__action");
	if (hint) {
		hint.textContent = (element && element.getAttribute("data-hint")) || "—";
	}
}
