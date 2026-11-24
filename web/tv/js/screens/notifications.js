/**
 * SC-04 通知画面(設計書 3.1)。通知の一覧(新しい順)。決定で既読にする(API-08)。
 * 初期フォーカスは先頭の未読(なければ先頭)。
 */

import { append, button, clear, dateTime, el, icon, toastError } from "../ui.js";
import { createScreen } from "./base.js";

var LEVEL_ICON = { info: "info", warn: "alert", alert: "bell" };
var LEVEL_LABEL = { info: "お知らせ", warn: "注意", alert: "呼び出し" };

/**
 * 通知画面を作る。
 * @param {Document} doc
 * @param {object} deps
 * @param {object} deps.api
 * @param {object} deps.store
 * @param {object} deps.router
 */
export function createNotificationsScreen(doc, deps) {
	var root = doc.getElementById("screen-notifications");
	var items = null; // null は読み込み中

	function markRead(n) {
		if (n.read) {
			return;
		}
		n.read = true; // 先に画面を変える(楽観的更新)
		deps.store.setUnreadCount(Math.max(0, deps.store.get().unreadCount - 1));
		screen.rerender();
		deps.api.markNotificationRead(n.id).catch(function (err) {
			n.read = false;
			deps.store.setUnreadCount(deps.store.get().unreadCount + 1);
			screen.rerender();
			toastError(doc, err);
		});
	}

	var screen = createScreen(doc, root, {
		initialIndex: function (list) {
			var first = list.filter(function (b) {
				return b.classList.contains("is-unread");
			})[0];
			return first ? list.indexOf(first) : 0;
		},
		onClose: function () {
			items = null;
		},
		render: function (s) {
			if (items === null) {
				items = [];
				deps.api.getNotifications(false).then(
					function (list) {
						items = list;
						screen.rerender();
					},
					function (err) {
						toastError(doc, err);
					},
				);
			}
			clear(root);
			var list = el(doc, "div", "list");
			items.forEach(function (n) {
				var b = button(doc, "list-item" + (n.read ? "" : " is-unread"), null, n.read ? "既読です" : "既読にする");
				b.setAttribute("data-key", String(n.id));
				b.setAttribute("aria-label", (n.read ? "" : "未読 ") + LEVEL_LABEL[n.level] + " " + n.message);
				append(b, [
					icon(doc, LEVEL_ICON[n.level] || "info", "list-item__icon list-item__icon--" + n.level),
					append(el(doc, "span", "list-item__body"), [
						el(doc, "span", "list-item__title", n.message),
						el(doc, "span", "list-item__text num", LEVEL_LABEL[n.level] + " · " + dateTime(new Date(n.created_at))),
					]),
					n.read ? null : el(doc, "span", "unread-dot"),
				]);
				list.appendChild(
					s.on(b, {
						enter: function () {
							markRead(n);
						},
					}),
				);
			});
			if (!items.length) {
				list.appendChild(el(doc, "p", "list-empty", "通知はありません"));
				var back = button(doc, "control control--button", "戻る", "ホームに戻る");
				back.setAttribute("data-key", "back");
				list.appendChild(
					s.on(back, {
						enter: function () {
							deps.router.back();
						},
					}),
				);
			}
			append(root, [append(el(doc, "header", "screen__header"), [el(doc, "h1", "screen__title", "通知")]), list]);
		},
	});
	return screen;
}
