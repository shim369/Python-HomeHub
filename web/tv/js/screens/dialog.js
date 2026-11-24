/**
 * SC-06 確認ダイアログ(設計書 3.1・3.2・4.2 の6)。
 *
 * 「おやすみを実行しますか」と、含まれる操作の要約を出す。初期フォーカスは「いいえ」(誤操作防止)。
 * 戻るキーは「いいえ」と同じ。閉じると、開く前の要素にフォーカスが戻る。
 */

import { append, button, clear, el } from "../ui.js";
import { createScreen } from "./base.js";

/**
 * 確認ダイアログを作る。
 * @param {Document} doc
 * @param {object} router router.js の createRouter の戻り値
 * @returns {{confirm: function(object): Promise<boolean>, screen: object}}
 */
export function createDialog(doc, router) {
	var root = doc.getElementById("dialog");
	var resolver = null;

	function finish(answer) {
		var resolve = resolver;
		resolver = null;
		router.closeOverlay(screen);
		if (resolve) {
			resolve(answer);
		}
	}

	var screen = createScreen(doc, root, {
		columns: "row",
		initialIndex: function () {
			return 1; // 「いいえ」
		},
		onBack: function () {
			finish(false);
		},
		render: function (s, params) {
			var box = clear(root.querySelector(".dialog__box"));
			var lines = append(
				el(doc, "ul", "dialog__lines"),
				(params.lines || []).map(function (line) {
					return el(doc, "li", null, line);
				}),
			);
			var yes = s.on(button(doc, "dialog__button dialog__button--yes", params.yesLabel || "はい", params.yesHint || "実行する"), {
				enter: function () {
					finish(true);
				},
			});
			var no = s.on(button(doc, "dialog__button", "いいえ", "やめる"), {
				enter: function () {
					finish(false);
				},
			});
			append(box, [
				el(doc, "p", "dialog__title", params.title),
				params.lines && params.lines.length ? lines : null,
				append(el(doc, "div", "dialog__buttons"), [yes, no]),
			]);
		},
	});

	return {
		screen: screen,
		/**
		 * 確認ダイアログを出し、「はい」なら true で解決する。
		 * @param {{title: string, lines: string[], yesLabel: string, yesHint: string}} params
		 */
		confirm: function (params) {
			if (resolver) {
				finish(false); // 前のダイアログは「いいえ」で閉じる
			}
			return new Promise(function (resolve) {
				resolver = resolve;
				router.openOverlay(screen, params);
			});
		},
	};
}
