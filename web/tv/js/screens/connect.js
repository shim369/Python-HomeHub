/**
 * SC-11 接続コード(設計書 3.1・5.6。cloud モード)。
 *
 * まだつないでいないテレビに、6桁のコードとスマホで開く URL を出す。リモコンの操作はない。
 * 持ち主がスマホで承認すると、ホーム画面に変わる。
 */

import { createDeviceAuth, formatCode, noticeText, restText } from "../../../shared/js/device-auth.js";

/**
 * @param {Document} doc
 * @param {object} deps
 * @param {object} deps.api
 * @param {string} deps.url スマホで開く URL
 * @param {function()} deps.onConnected つながったとき
 * @param {object} [deps.timers] テスト用
 * @param {function(): number} [deps.now] テスト用
 */
export function createConnectScreen(doc, deps) {
	var root = doc.getElementById("connect");
	var code = root.querySelector(".connect__code");
	var rest = root.querySelector(".connect__rest");
	var notice = root.querySelector(".connect__notice");
	root.querySelector(".connect__url").textContent = deps.url;

	var auth = createDeviceAuth({
		api: deps.api,
		kind: "tv",
		timers: deps.timers,
		now: deps.now,
		onCode: function (value) {
			code.textContent = formatCode(value);
		},
		onRest: function (sec) {
			rest.textContent = restText(sec);
		},
		onNotice: function (kind) {
			notice.textContent = noticeText(kind);
		},
		onConnected: function () {
			root.hidden = true;
			deps.onConnected();
		},
	});

	return {
		show: function () {
			root.hidden = false;
			auth.start();
		},
	};
}
