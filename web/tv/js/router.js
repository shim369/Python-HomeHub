/**
 * 画面遷移と「戻る」の履歴(設計書 2.3・3.2・4.1・4.2)。
 *
 * - 画面(SC-01〜05)は積み重ねて持つ。push で上に開き、戻るで1つ前に戻る。前の画面では、
 *   移る前に選んでいた要素にフォーカスが戻る(4.2 の5)
 * - 重ねて出す表示(SC-06 確認ダイアログ・SC-07 割り込み通知・SC-08 接続エラー)は、画面の上に積む。
 *   キーは一番上だけに渡すので、表示中はフォーカスがその中に閉じ込められる(4.2 の6)
 * - 画面が処理しなかったキーはここで処理する:戻る、緑=ホーム、黄=設定、赤=おやすみ、青=外出(4.1)
 *
 * 画面の形:{ root, open(params), close(), resume(), handleAction(action, isRepeat), focusElement(el) }
 */

import { toAction } from "./keymap.js";

/**
 * router を作る。
 * @param {Document} doc
 * @param {object} [options]
 * @param {function(string)} [options.onColorKey] 黄・赤・青のキー("yellow" / "red" / "blue")
 */
export function createRouter(doc, options) {
	var opts = options || {};
	var screens = [];
	var overlays = [];

	/** 一番上(キーを渡す先) */
	function top() {
		return overlays.length ? overlays[overlays.length - 1] : screens[screens.length - 1];
	}

	/** 操作ガイドの「戻る」を、戻れるときだけ出す */
	function updateBackHint() {
		var hint = doc.getElementById("hint-back");
		if (hint) {
			hint.hidden = screens.length <= 1 && overlays.length === 0;
		}
	}

	function resumeTop() {
		var t = top();
		if (t) {
			t.resume();
		}
		updateBackHint();
	}

	var router = {
		/** 最初の画面(ホーム)を開く */
		start: function (home) {
			screens = [home];
			home.open();
			updateBackHint();
		},

		/** 画面を上に開く */
		push: function (screen, params) {
			screens.push(screen);
			screen.open(params);
			updateBackHint();
		},

		/** 1つ前の画面に戻る(ホームでは何もしない。4.1) */
		back: function () {
			if (screens.length <= 1) {
				return false;
			}
			screens.pop().close();
			resumeTop();
			return true;
		},

		/** ホームに戻る(緑のキー。4.1) */
		home: function () {
			while (screens.length > 1) {
				screens.pop().close();
			}
			resumeTop();
		},

		/** 重ねて出す表示を開く */
		openOverlay: function (overlay, params) {
			if (overlays.indexOf(overlay) !== -1) {
				return;
			}
			overlays.push(overlay);
			overlay.open(params);
			updateBackHint();
		},

		/** 重ねて出す表示を閉じ、開く前の要素にフォーカスを戻す(4.2 の6) */
		closeOverlay: function (overlay) {
			var i = overlays.indexOf(overlay);
			if (i === -1) {
				return;
			}
			overlays.splice(i, 1);
			overlay.close();
			resumeTop();
		},

		/** 今の画面の数(ホームだけなら 1) */
		depth: function () {
			return screens.length;
		},

		isOverlayOpen: function (overlay) {
			return overlays.indexOf(overlay) !== -1;
		},

		/** 操作を一番上に渡し、処理されなかったものをここで処理する */
		handleAction: function (action, isRepeat) {
			var t = top();
			if (t && t.handleAction(action, isRepeat)) {
				return;
			}
			if (overlays.length) {
				return; // 重ねて出す表示の間は、ほかの画面へ行かない
			}
			if (action === "back") {
				router.back();
			} else if (action === "green") {
				router.home();
			} else if ((action === "yellow" || action === "red" || action === "blue") && opts.onColorKey) {
				opts.onColorKey(action);
			}
		},

		/** キー入力・クリック・フォーカスを受け取り始める */
		listen: function () {
			// リモコン(開発中はキーボード)のキー(4.1)
			doc.addEventListener("keydown", function (event) {
				var action = toAction(event.key);
				if (!action) {
					// 開発中のキーボードのスペースキーは、ボタンの標準動作でクリック(=決定)になってしまうため止める。
					// リモコンにスペースキーはないので、4.1 の割り当てには入れない
					if (event.key === " ") {
						event.preventDefault();
					}
					return;
				}
				// ボタンの標準動作(Enter でクリック、Backspace で戻るなど)を止め、画面側で処理する
				event.preventDefault();
				router.handleAction(action, event.repeat);
			});

			// 開発中にマウスで押したとき:フォーカスを移してから決定と同じ動作をする
			doc.addEventListener("click", function (event) {
				var target = event.target.closest ? event.target.closest("button") : null;
				var t = top();
				if (target && t && t.focusElement(target)) {
					router.handleAction("enter", false);
				}
			});

			// ブラウザのフォーカスが別の要素へ移ったときは、画面のフォーカスもそちらに合わせる
			doc.addEventListener("focusin", function (event) {
				var t = top();
				if (t) {
					t.focusElement(event.target);
				}
			});
		},
	};
	return router;
}

/**
 * 1つの画面だけでキー入力を受け取る(テストや、画面が1つのとき用)。
 * @param {Document} doc
 * @param {object} screen
 */
export function startRouter(doc, screen) {
	var router = createRouter(doc);
	router.start({
		root: null,
		open: function () {},
		close: function () {},
		resume: function () {},
		handleAction: screen.handleAction,
		focusElement: screen.focusElement,
	});
	router.listen();
	return router;
}
