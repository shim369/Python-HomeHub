/**
 * SC-08 接続エラー画面(設計書 3.1・8.1)。
 *
 * サーバに接続できないことを全画面で出す。初期フォーカスは「再試行」。30秒ごとに自動で再試行する。
 * つながったら閉じて、onRecovered(全部を読み込み直す)を呼ぶ。
 */

import { append, button, clear, el, icon } from "../ui.js";
import { createScreen } from "./base.js";

/** 自動で再試行する間隔(8.1) */
export var RETRY_INTERVAL_MS = 30 * 1000;

/**
 * 接続エラー画面を作る。
 * @param {Document} doc
 * @param {object} router
 * @param {object} api web/shared/js/api.js
 * @param {object} [options]
 * @param {function()} [options.onRecovered] つながったとき
 * @param {object} [options.timers] setInterval・clearInterval の代わり(テスト用)
 */
export function createOffline(doc, router, api, options) {
	var opts = options || {};
	var timers = opts.timers || window;
	var root = doc.getElementById("offline");
	var timer = null;
	var checking = false;

	/** API-13 でサーバが動いているか確かめ、動いていれば閉じる */
	async function retry() {
		if (checking) {
			return;
		}
		checking = true;
		try {
			await api.health();
			if (router.isOverlayOpen(screen)) {
				router.closeOverlay(screen);
			}
			if (opts.onRecovered) {
				opts.onRecovered();
			}
		} catch (e) {
			// まだつながらない。表示はそのまま
		} finally {
			checking = false;
		}
	}

	var screen = createScreen(doc, root, {
		onBack: function () {}, // 戻るキーでは閉じない(つながるまで操作できないため)
		onClose: function () {
			if (timer) {
				timers.clearInterval(timer);
				timer = null;
			}
		},
		render: function (s) {
			var box = clear(root.querySelector(".offline__box"));
			append(box, [
				icon(doc, "offline", "offline__icon"),
				el(doc, "p", "offline__title", "サーバに接続できません"),
				el(doc, "p", "offline__text", "30秒ごとに自動で再試行します"),
				s.on(button(doc, "offline__retry", "再試行", "もう一度つなぐ"), { enter: retry }),
			]);
		},
	});

	var controller = {
		screen: screen,
		/** 接続エラー画面を出す(出ていれば何もしない) */
		show: function () {
			if (router.isOverlayOpen(screen)) {
				return;
			}
			router.openOverlay(screen);
			timer = timers.setInterval(retry, RETRY_INTERVAL_MS);
		},
		/** サーバが動いているか確かめ、動いていなければ出す(SSE が切れたときなど) */
		check: async function () {
			try {
				await api.health();
			} catch (e) {
				if (e && e.code === "NETWORK_ERROR") {
					controller.show();
				}
			}
		},
		retry: retry,
	};
	return controller;
}
