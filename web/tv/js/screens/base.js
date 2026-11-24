/**
 * SC-02〜08 の共通の作り(設計書 4.2・4.3)。
 *
 * 画面の中で data-focus を付けた要素をフォーカスの対象にし、columns(列の数)と
 * data-span(何列分の幅か)で上下左右の移動先を決める(focus.js の layout と同じ決まり)。
 * 決定キーと、←→ などの要素ごとのキーの処理は on(el, {enter, key}) で登録する。
 *
 * 作った画面は router.js の画面の形 { root, open, close, resume, handleAction, focusElement } を持つ。
 */

import { createFocusManager } from "../focus.js";
import { showHint } from "../ui.js";

/**
 * 画面を作る。
 * @param {Document} doc
 * @param {HTMLElement} root 画面の要素(閉じている間は hidden)
 * @param {object} options
 * @param {function(object, *)} options.render 開いたときに中身を描く(screen, params)
 * @param {number|string|function(): (number|string)} [options.columns] 列の数。"row" なら横一列。既定は 1
 * @param {function(HTMLElement[]): number} [options.initialIndex] 初期フォーカスの位置(4.2 の1)
 * @param {function()} [options.onBack] 戻るキーをこの画面で処理する(ダイアログを閉じるなど)
 * @param {function()} [options.onClose] 閉じたとき(購読やタイマーを止める)
 * @param {function(): number} [options.now] focus.js に渡す現在時刻(テスト用)
 */
export function createScreen(doc, root, options) {
	var handlers = new Map();

	function items() {
		return Array.prototype.filter.call(root.querySelectorAll("[data-focus]"), function (el) {
			return !el.hidden;
		});
	}

	function columns() {
		var c = typeof options.columns === "function" ? options.columns() : options.columns;
		return c || 1;
	}

	function handlerOf(el) {
		return handlers.get(el) || {};
	}

	var manager = createFocusManager(
		{
			initial: "main",
			groups: {
				main: {
					items: items,
					get columns() {
						return columns();
					},
					span: function (el) {
						return Number(el.getAttribute("data-span")) || 1;
					},
					entry: function (fromGroup, list) {
						return options.initialIndex ? options.initialIndex(list) : 0;
					},
					onEnter: function (el) {
						var h = handlerOf(el);
						if (h.enter) {
							h.enter(el);
						}
					},
					onKey: function (action, el) {
						var h = handlerOf(el);
						return Boolean(h.key && h.key(action, el));
					},
				},
			},
		},
		{
			now: options.now,
			onFocus: function (el) {
				showHint(doc, el);
			},
		},
	);

	var screen = {
		root: root,

		/** 要素に、決定(enter)と要素ごとのキー(key。処理したら true)を登録する */
		on: function (el, h) {
			el.setAttribute("data-focus", "");
			handlers.set(el, h);
			return el;
		},

		/** 画面を開いて描き、初期フォーカスを当てる */
		open: function (params) {
			handlers.clear();
			root.hidden = false;
			options.render(screen, params);
			manager.start();
		},

		close: function () {
			root.hidden = true;
			if (options.onClose) {
				options.onClose();
			}
		},

		/** 重ねた表示や次の画面から戻ったとき、前に選んでいた要素に戻す(4.2 の5・6) */
		resume: function () {
			manager.refocus();
		},

		/**
		 * 中身を描き直す。前にフォーカスしていた要素と同じ data-key の要素があれば、そこにフォーカスを戻す
		 * @param {*} params render に渡す値
		 */
		rerender: function (params) {
			var cur = manager.current();
			var key = cur ? cur.element.getAttribute("data-key") : null;
			handlers.clear();
			options.render(screen, params);
			var same = key
				? items().filter(function (el) {
						return el.getAttribute("data-key") === key;
					})[0]
				: null;
			if (same) {
				manager.focusElement(same);
			} else {
				manager.refocus();
			}
		},

		handleAction: function (action, isRepeat) {
			if (action === "back" && options.onBack) {
				options.onBack();
				return true;
			}
			return manager.handleAction(action, isRepeat);
		},

		focusElement: manager.focusElement,
		current: manager.current,
	};
	return screen;
}
