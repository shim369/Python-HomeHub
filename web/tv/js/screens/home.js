/**
 * ホーム画面 SC-01(設計書 3.3・4.3 版1.9)。
 *
 * - focusMap:4.3 の移動表をそのまま写したもの
 * - 決定キー:部屋タブは下の家電カードをその部屋に切り替える
 * - 操作ガイド:フォーカス中の要素の data-hint を「OK ○○」に出す(3.3)
 *
 * 家電カード・シーン・通知・設定の決定で開く画面(SC-02〜06)は、まだない。
 */

import { createFocusManager } from "../focus.js";

/**
 * ホーム画面を作る。
 * @param {Document} doc
 * @param {object} [options] focus.js の createFocusManager に渡すオプション(テスト用)
 */
export function createHomeScreen(doc, options) {
	var opts = options || {};
	var hint = doc.querySelector(".hint__action");

	function all(selector) {
		return Array.prototype.slice.call(doc.querySelectorAll(selector));
	}

	function tabs() {
		return all(".tabs .tab");
	}

	/** 表示中の家電カードだけを並び順で返す */
	function cards() {
		return all("#device-cards .card").filter(function (el) {
			return !el.hidden;
		});
	}

	/** 部屋タブの決定:下の家電カードをその部屋の家電に切り替える(4.3)。フォーカスは動かさない */
	function selectRoom(tab) {
		var room = tab.getAttribute("data-room");
		tabs().forEach(function (t) {
			t.setAttribute("aria-selected", String(t === tab));
		});
		all("#device-cards .card").forEach(function (card) {
			card.hidden = !(room === "all" || card.getAttribute("data-room") === room);
		});
	}

	var focusMap = {
		initial: "cards", // 初期フォーカス:家電カードの左上
		groups: {
			tabs: {
				items: tabs,
				columns: "row",
				edges: { right: "actions", down: "cards" },
				entry: function (fromGroup, items) {
					// 通知・設定ボタンから← で入るときは右端の部屋(docs/questions.md Q-UI-01)
					if (fromGroup === "actions") {
						return items.length - 1;
					}
					// 家電カードから↑で入るときは選択中の部屋(4.3)
					var selected = items.filter(function (t) {
						return t.getAttribute("aria-selected") === "true";
					})[0];
					return selected ? items.indexOf(selected) : 0;
				},
				onEnter: selectRoom,
			},
			actions: {
				items: function () {
					return all(".topbar__actions .icon-btn");
				},
				columns: "row",
				edges: { left: "tabs", down: "cards" },
				// TODO: 通知画面(SC-04)・設定画面(SC-05)ができたら、決定で開く
			},
			cards: {
				items: cards,
				columns: 3,
				// PC のカードは2列分の幅(3.3)。2列目と3列目の両方の位置として扱う(4.3)
				span: function (el) {
					return el.classList.contains("card--wide") ? 2 : 1;
				},
				edges: { up: "tabs", left: "scenes" },
				entry: function () {
					return 0; // 1行目の左端(1列目の一番上)
				},
				// TODO: 家電操作画面(SC-02)ができたら、決定で開く
			},
			scenes: {
				items: function () {
					return all(".scenes__grid .scene");
				},
				columns: 2,
				edges: { right: "cards" },
				entry: function (fromGroup) {
					// 家電カードから← で入るときは右の列の上(外出)(4.3)
					return fromGroup === "cards" ? 1 : 0;
				},
				// TODO: 確認ダイアログ(SC-06)・シーン画面(SC-03)ができたら、決定で開く
			},
		},
		// 戻る・カラーボタン(4.1)。ホームでは戻るキーで何もしない。
		// TODO: 赤=おやすみ・青=外出(SC-06)、黄=設定(SC-05)は、その画面ができたらつなぐ
		onAction: function () {},
	};

	var manager = createFocusManager(focusMap, {
		now: opts.now,
		onFocus: function (el) {
			if (hint) {
				hint.textContent = el.getAttribute("data-hint") || "";
			}
			if (opts.onFocus) {
				opts.onFocus(el);
			}
		},
	});

	return {
		start: manager.start,
		handleAction: manager.handleAction,
		focusElement: manager.focusElement,
		current: manager.current,
	};
}
