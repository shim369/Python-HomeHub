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
import { append, button, el, icon, showHint } from "../ui.js";

/** 画面の左上の「戻る」ボタンの data-key */
export var BACK_KEY = "screen-back";

/**
 * 画面を作る。
 * @param {Document} doc
 * @param {HTMLElement} root 画面の要素(閉じている間は hidden)
 * @param {object} options
 * @param {function(object, *)} options.render 開いたときに中身を描く(screen, params)
 * @param {number|string|function(): (number|string)} [options.columns] 列の数。"row" なら横一列。既定は 1
 * @param {function(HTMLElement[]): number} [options.initialIndex] 初期フォーカスの位置(4.2 の1)
 * @param {function()} [options.onBack] 戻るキーをこの画面で処理する(ダイアログを閉じるなど)
 * @param {function()} [options.onBackButton] これを渡すと、見出し(.screen__header)の左に「戻る」ボタンを出し、
 *   決定・クリックでこれを呼ぶ(リモコンの戻るキーと同じ。docs/questions.md Q-UI-12)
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
						// 「戻る」ボタンは初期フォーカスにしない(初期フォーカスは 3.1 のとおり、その次の要素から数える)
						var hasBack = list.length > 1 && list[0].getAttribute("data-key") === BACK_KEY;
						var rest = hasBack ? list.slice(1) : list;
						var i = options.initialIndex ? options.initialIndex(rest) : 0;
						return hasBack ? i + 1 : i;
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

	/** 見出しの左に「戻る」ボタンを置く。一番上の行にまるごと置くので、どこからでも ↑ で届く */
	function addBackButton() {
		var header = root.querySelector(".screen__header");
		if (!options.onBackButton || !header) {
			return;
		}
		var b = button(doc, "back-button", null, "ひとつ前の画面に戻る");
		b.setAttribute("data-key", BACK_KEY);
		b.setAttribute("data-span", String(typeof columns() === "number" ? columns() : 1));
		b.setAttribute("aria-label", "戻る");
		append(b, [icon(doc, "back", "back-button__icon"), el(doc, "span", null, "戻る")]);
		header.insertBefore(b, header.firstChild);
		screen.on(b, { enter: options.onBackButton });
	}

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
			addBackButton();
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
			addBackButton();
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

		/** 中身を描き直し、初期フォーカス(4.2 の1)を当て直す。読み込みが終わったときに使う */
		reset: function (params) {
			handlers.clear();
			options.render(screen, params);
			addBackButton();
			manager.start();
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
