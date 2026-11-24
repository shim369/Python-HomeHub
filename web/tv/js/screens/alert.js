/**
 * SC-07 割り込み通知(設計書 3.1・4.2 の6)。
 *
 * alert の通知(ドアホンなど)を画面右上に出す。初期フォーカスは「閉じる」。10秒で自動で閉じる。
 * 閉じると、開く前の要素にフォーカスが戻る。
 */

import { append, button, clear, dateTime, el, icon } from "../ui.js";
import { createScreen } from "./base.js";

/** 自動で閉じるまでの時間(3.1) */
export var ALERT_DURATION_MS = 10 * 1000;

/**
 * 割り込み通知を作る。
 * @param {Document} doc
 * @param {object} router
 * @param {object} [options]
 * @param {object} [options.timers] setTimeout・clearTimeout の代わり(テスト用)
 */
export function createAlert(doc, router, options) {
	var timers = (options && options.timers) || window;
	var root = doc.getElementById("alert");
	var timer = null;

	function close() {
		if (timer) {
			timers.clearTimeout(timer);
			timer = null;
		}
		router.closeOverlay(screen);
	}

	var screen = createScreen(doc, root, {
		onBack: close,
		render: function (s, notification) {
			var box = clear(root.querySelector(".alert__box"));
			var closeButton = s.on(button(doc, "alert__close", "閉じる", "通知を閉じる"), { enter: close });
			append(box, [
				append(el(doc, "div", "alert__head"), [icon(doc, "bell", "alert__icon"), el(doc, "p", "alert__label", "お知らせ")]),
				el(doc, "p", "alert__message", notification.message),
				el(doc, "p", "alert__time num", dateTime(new Date(notification.created_at))),
				closeButton,
			]);
		},
	});

	return {
		screen: screen,
		/** 通知を出す。表示中なら中身を入れ替え、10秒を数え直す */
		show: function (notification) {
			if (router.isOverlayOpen(screen)) {
				screen.rerender(notification);
			} else {
				router.openOverlay(screen, notification);
			}
			if (timer) {
				timers.clearTimeout(timer);
			}
			timer = timers.setTimeout(close, ALERT_DURATION_MS);
		},
		close: close,
	};
}
