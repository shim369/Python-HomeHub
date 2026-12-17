/**
 * TV 画面とスマホ画面で共通に使う、DOM の小さな部品と 8.1 のエラーの文言。
 *
 * 外から来た文字は textContent で入れる(HTML として解釈しない。SEC-07)。
 */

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
		case "RATE_LIMITED":
			return "操作が多すぎます。少し待ってください";
		case "VALIDATION_ERROR":
			return null; // 8.1:表示しない(画面側で範囲外の値を送らないため)。ログのみ
		default:
			return "操作できませんでした。もう一度お試しください";
	}
}

/** 読み込み中の表示(index.html の #loading。8.2)を隠す。何度呼んでもよい */
export function hideLoading(doc) {
	var node = doc.getElementById("loading");
	if (node) {
		node.hidden = true;
	}
}
