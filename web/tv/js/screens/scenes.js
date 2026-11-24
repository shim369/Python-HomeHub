/**
 * SC-03 シーン画面(設計書 3.1)。シーンの一覧と、それぞれに含まれる操作。
 * 初期フォーカスは先頭のシーン。決定で確認ダイアログ(SC-06)を出して実行する。
 */

import { append, button, clear, describeChanges, el, icon } from "../ui.js";
import { createScreen } from "./base.js";

/**
 * シーンに含まれる操作を「リビングの照明:OFF」のような行にする(SC-03・SC-06)。
 * @param {object} scene API-05 のシーン
 * @param {object} store web/shared/js/store.js
 */
export function sceneLines(scene, store) {
	return (scene.actions || []).map(function (a) {
		var d = store.findDevice(a.device_id);
		return (d ? d.name : a.device_id) + ":" + describeChanges(a.changes);
	});
}

/**
 * シーン画面を作る。
 * @param {Document} doc
 * @param {object} deps
 * @param {object} deps.store
 * @param {function(string)} deps.runScene シーンを確認してから実行する(main.js)
 * @param {object} deps.router
 */
export function createScenesScreen(doc, deps) {
	var root = doc.getElementById("screen-scenes");
	return createScreen(doc, root, {
		onBackButton: function () {
			deps.router.back();
		},
		render: function (s) {
			clear(root);
			var list = el(doc, "div", "list");
			deps.store.get().scenes.forEach(function (scene) {
				var b = button(doc, "list-item list-item--scene", null, "「" + scene.name + "」を実行する");
				b.setAttribute("data-key", scene.id);
				append(b, [
					icon(doc, "play", "list-item__icon"),
					append(el(doc, "span", "list-item__body"), [
						el(doc, "span", "list-item__title", scene.name),
						el(doc, "span", "list-item__text", sceneLines(scene, deps.store).join(" / ")),
					]),
				]);
				list.appendChild(
					s.on(b, {
						enter: function () {
							deps.runScene(scene.id);
						},
					}),
				);
			});
			append(root, [append(el(doc, "header", "screen__header"), [el(doc, "h1", "screen__title", "シーン")]), list]);
		},
	});
}
