/**
 * TV 画面で共通に使う小さな部品(要素・アイコン・エラーの文言・トースト)。
 *
 * - 外から来た文字は textContent で入れる。innerHTML は ICONS の決まった SVG にだけ使う(SEC-07)
 * - エラーの文言は 8.1 の表のとおり
 */

/** アイコン(線で描いた SVG。8.2) */
export var ICONS = {
	light: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
	aircon: '<path d="M6 12H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 8h12"/><path d="M18.3 17.7a2.5 2.5 0 0 1-3.16 3.83 2.53 2.53 0 0 1-1.14-2V12"/><path d="M6.6 15.6A2 2 0 1 0 10 17v-5"/>',
	curtain: '<path d="M3 3h18"/><path d="M20 7H8"/><path d="M20 11H8"/><path d="M10 19h10"/><path d="M8 15h12"/><path d="M4 3v14"/><circle cx="4" cy="19" r="2"/>',
	doorbell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
	pc: '<rect width="20" height="14" x="2" y="3" rx="2"/><path d="M8 21h8M12 17v4"/>',
	thermo: '<path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z"/>',
	volume: '<path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><path d="M16 9a5 5 0 0 1 0 6"/><path d="M19.4 5.6a9 9 0 0 1 0 12.8"/>',
	muted: '<path d="M11 4.7a.7.7 0 0 0-1.2-.5L6.4 7.6A1.4 1.4 0 0 1 5.4 8H3a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2.4a1.4 1.4 0 0 1 1 .4l3.4 3.4a.7.7 0 0 0 1.2-.5z"/><path d="M22 9l-6 6M16 9l6 6"/>',
	phone: '<rect width="14" height="20" x="5" y="2" rx="2"/><path d="M12 18h.01"/>',
	moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
	exit: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
	tv: '<rect width="20" height="15" x="2" y="7" rx="2"/><path d="m17 2-5 5-5-5"/>',
	play: '<path d="M7 4l13 8-13 8z"/>',
	grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
	sunny: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
	cloudy: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
	rainy: '<path d="M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24"/><path d="M16 14v6M8 14v6M12 16v6"/>',
	snowy: '<path d="M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24"/><path d="M8 15h.01M8 19h.01M12 17h.01M12 21h.01M16 15h.01M16 19h.01"/>',
	back: '<path d="M15 18l-6-6 6-6"/>',
	power: '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>',
	bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
	alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
	info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
	minus: '<path d="M5 12h14"/>',
	plus: '<path d="M12 5v14M5 12h14"/>',
	link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
	offline: '<path d="M12 20h.01M8.5 16.43a5 5 0 0 1 7 0M2 8.82a15 15 0 0 1 4.17-2.65M10.66 5c4.01-.36 8.14.9 11.34 3.76M16.85 11.25a10 10 0 0 1 2.22 1.68M5 13a10 10 0 0 1 5.24-2.76M2 2l20 20"/>',
};

/** エアコンのモード(7.1)の表示名 */
export var AIRCON_MODES = { cool: "冷房", heat: "暖房", dry: "除湿", auto: "自動" };

/** 要素を作る。text は textContent で入れる(HTML として解釈しない。SEC-07) */
export function el(doc, tag, className, text) {
	var node = doc.createElement(tag);
	if (className) {
		node.className = className;
	}
	if (text !== undefined && text !== null) {
		node.textContent = String(text);
	}
	return node;
}

/** 決まった SVG アイコンを作る(innerHTML は ICONS の中身にだけ使う。SEC-07) */
export function icon(doc, name, className) {
	var wrap = doc.createElement("span");
	wrap.innerHTML =
		'<svg viewBox="0 0 24 24" aria-hidden="true"' +
		(className ? ' class="' + className + '"' : "") +
		">" +
		(ICONS[name] || ICONS.play) +
		"</svg>";
	return wrap.firstChild;
}

/** 子要素をまとめて足す(null は飛ばす) */
export function append(parent, children) {
	children.forEach(function (child) {
		if (child) {
			parent.appendChild(child);
		}
	});
	return parent;
}

/** 子要素をすべて消す */
export function clear(node) {
	while (node.firstChild) {
		node.removeChild(node.firstChild);
	}
	return node;
}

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

// ---------------------------------------------------------------- エラーの表示(8.1)

/**
 * API のエラーを、画面に出す文言にする(8.1)。出さないもの(VALIDATION_ERROR)は null。
 * @param {object} error api.js の ApiError
 * @param {string} [name] 家電名など(「リビングのエアコンに接続できません」)
 */
export function errorMessage(error, name) {
	switch (error && error.code) {
		case "DEVICE_OFFLINE":
			return (name || "家電") + "に接続できません";
		case "DEVICE_BUSY":
			return (name || "家電") + "が動作中です。少し待ってから操作してください";
		case "PC_CONTROL_UNAVAILABLE":
			return "PCでこの操作を実行できませんでした";
		case "RATE_LIMITED":
			return "操作が多すぎます。少し待ってください";
		case "VALIDATION_ERROR":
			return null; // 8.1:表示しない(画面側で範囲外の値を送らないため)。ログのみ
		default:
			return "操作できませんでした。もう一度お試しください";
	}
}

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
		} else if (key === "volume") {
			parts.push("音量" + v);
		} else if (key === "muted") {
			parts.push(v ? "ミュート" : "ミュート解除");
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
