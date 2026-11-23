/**
 * 画面遷移と「戻る」の履歴(設計書 2.3)。
 *
 * 今はホーム画面だけなので、キー入力を今の画面に渡すところまで。
 * 画面が増えたら、ここで画面の切り替えと戻るの履歴(4.2 の5)を持つ。
 */

import { toAction } from "./keymap.js";

/**
 * キー入力・クリック・フォーカスを、今の画面に渡し始める。
 * @param {Document} doc
 * @param {{handleAction: function(string, boolean): boolean, focusElement: function(HTMLElement): boolean}} screen
 */
export function startRouter(doc, screen) {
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
		screen.handleAction(action, event.repeat);
	});

	// 開発中にマウスで押したとき:フォーカスを移してから決定と同じ動作をする
	doc.addEventListener("click", function (event) {
		var target = event.target.closest ? event.target.closest("button") : null;
		if (target && screen.focusElement(target)) {
			screen.handleAction("enter", false);
		}
	});

	// ブラウザのフォーカスが別の要素へ移ったときは、画面のフォーカスもそちらに合わせる
	doc.addEventListener("focusin", function (event) {
		screen.focusElement(event.target);
	});
}
