/**
 * SC-05 設定画面(設計書 3.1・5.4・8.3)。
 *
 * - 表示設定(API-11):文字サイズ(標準・大)、ハイコントラスト、動きを減らす
 * - 「スマホを接続」:API-15 で 6 桁の PIN を発行して大きく表示する(5分で期限切れ)。接続用の URL も出す
 *   (QR コードは出していない。docs/questions.md Q-UI-07)
 * - 接続中のスマホの一覧(API-17)と解除(API-18)
 * 初期フォーカスは文字サイズ。
 */

import { append, button, clear, dateTime, el, hhmm, showToast, toastError } from "../ui.js";
import { createScreen } from "./base.js";

var DEFAULT_SETTINGS = { font_size: "standard", high_contrast: false, reduce_motion: false };

/**
 * 表示設定を画面に当てる(<html> のクラス。css/main.css)。
 * @param {Document} doc
 * @param {{font_size: string, high_contrast: boolean, reduce_motion: boolean}} settings
 */
export function applySettings(doc, settings) {
	var html = doc.documentElement;
	html.classList.toggle("font-large", settings.font_size === "large");
	html.classList.toggle("high-contrast", Boolean(settings.high_contrast));
	html.classList.toggle("reduce-motion", Boolean(settings.reduce_motion));
}

/**
 * 設定画面を作る。
 * @param {Document} doc
 * @param {object} deps
 * @param {object} deps.api
 * @param {object} deps.dialog screens/dialog.js
 * @param {object} deps.router
 * @param {function(): object} [deps.getClient] cloud モードなら、このテレビの接続(API-25 の client)
 * @param {function()} [deps.onLogout] このテレビの接続を解除したとき
 * @param {object} [deps.timers] setInterval・clearInterval の代わり(テスト用)
 * @param {function(): number} [deps.now] 現在時刻(ms。テスト用)
 */
export function createSettingsScreen(doc, deps) {
	var api = deps.api;
	var timers = deps.timers || window;
	var now = deps.now || function () {
		return Date.now();
	};
	var root = doc.getElementById("screen-settings");
	var settings = null;
	var clients = null;
	var pin = null; // { pin, url, expiresAt(ms) }
	var countdown = null;

	function clientKey(list) {
		return list
			.map(function (c) {
				return c.id;
			})
			.join(",");
	}

	/** 接続中のスマホを取り直す。変わったときだけ描き直す(フォーカスの拡大が動き直さないように) */
	function loadClients() {
		api.getPairedClients().then(
			function (list) {
				if (clients !== null && clientKey(list) === clientKey(clients)) {
					return;
				}
				clients = list;
				screen.rerender();
			},
			function () {
				clients = [];
				screen.rerender();
			},
		);
	}

	/** 設定を変えて API-11 で送る。失敗したら元に戻す */
	function update(changes) {
		var prev = settings;
		var next = {};
		Object.keys(settings).forEach(function (k) {
			next[k] = k in changes ? changes[k] : settings[k];
		});
		settings = next;
		applySettings(doc, settings);
		screen.rerender();
		api.putSettings(settings).catch(function (err) {
			settings = prev;
			applySettings(doc, settings);
			screen.rerender();
			toastError(doc, err);
		});
	}

	function issuePin() {
		api.issuePin().then(
			function (res) {
				pin = { pin: res.pin, url: res.url, expiresAt: new Date(res.expires_at).getTime() };
				startCountdown();
				screen.rerender();
			},
			function (err) {
				if (err && err.code === "FORBIDDEN") {
					// API-15 は PC 自身からだけ(SEC-01)。8.1 に文言がないため仮(docs/questions.md Q-DEMO-03)
					showToast(doc, "スマホの接続は、サーバを動かしているPCの画面からだけ行えます");
					return;
				}
				toastError(doc, err);
			},
		);
	}

	var CLIENTS_REFRESH_TICKS = 5;

	function startCountdown() {
		if (countdown) {
			timers.clearInterval(countdown);
		}
		var ticks = 0;
		countdown = timers.setInterval(function () {
			var rest = root.querySelector(".pin__rest");
			if (rest && pin) {
				rest.textContent = restText();
			}
			// 5 秒ごとに、端末が増えていないか(スマホで PIN を入れたか)一覧を取り直す
			ticks += 1;
			if (ticks % CLIENTS_REFRESH_TICKS === 0) {
				loadClients();
			}
		}, 1000);
	}

	function restText() {
		var sec = Math.max(0, Math.round((pin.expiresAt - now()) / 1000));
		if (sec === 0) {
			return "期限が切れました。もう一度「スマホを接続」を押してください";
		}
		return "残り " + Math.floor(sec / 60) + ":" + (sec % 60 < 10 ? "0" : "") + (sec % 60);
	}

	function revoke(client) {
		deps.dialog
			.confirm({ title: "「" + client.name + "」の接続を解除しますか", lines: ["解除すると、そのスマホからは操作できなくなります"], yesLabel: "解除する", yesHint: "接続を解除する" })
			.then(function (ok) {
				if (!ok) {
					return;
				}
				api.revokePairedClient(client.id).then(
					function () {
						showToast(doc, "「" + client.name + "」の接続を解除しました");
						loadClients();
					},
					function (err) {
						toastError(doc, err);
					},
				);
			});
	}

	/** cloud モード:このテレビの接続を解除する(5.6) */
	function logout() {
		deps.dialog
			.confirm({ title: "このテレビの接続を解除しますか", lines: ["もう一度使うには、持ち主のスマホでの承認が必要です"], yesLabel: "解除する", yesHint: "接続を解除する" })
			.then(function (ok) {
				if (ok) {
					api.logout().then(deps.onLogout, function (err) {
						toastError(doc, err);
					});
				}
			});
	}

	function row(s, key, label, value, hint, span, onEnter, pressed) {
		var b = button(doc, "control setting" + (pressed ? " is-on" : ""), null, hint);
		b.setAttribute("data-key", key);
		b.setAttribute("data-span", String(span));
		if (pressed !== undefined) {
			b.setAttribute("aria-pressed", String(Boolean(pressed)));
		}
		append(b, [el(doc, "span", "control__label", label), value === null ? null : el(doc, "span", "setting__value", value)]);
		return s.on(b, { enter: onEnter });
	}

	var screen = createScreen(doc, root, {
		onBackButton: function () {
			deps.router.back();
		},
		columns: 2,
		onClose: function () {
			if (countdown) {
				timers.clearInterval(countdown);
				countdown = null;
			}
			pin = null;
			clients = null;
		},
		render: function (s) {
			if (settings === null) {
				settings = DEFAULT_SETTINGS;
				api.getSettings().then(function (res) {
					settings = res;
					screen.rerender();
				}, function () {});
			}
			var self = deps.getClient ? deps.getClient() : null;
			if (clients === null && !self) {
				loadClients();
			}
			clear(root);
			var grid = el(doc, "div", "settings-grid");
			append(grid, [
				el(doc, "h2", "settings__heading", "表示"),
				row(s, "font-standard", "文字サイズ", "標準", "文字サイズを標準にする", 1, function () {
					update({ font_size: "standard" });
				}, settings.font_size === "standard"),
				row(s, "font-large", "文字サイズ", "大", "文字サイズを大きくする", 1, function () {
					update({ font_size: "large" });
				}, settings.font_size === "large"),
				row(s, "contrast", "ハイコントラスト", settings.high_contrast ? "ON" : "OFF", "ハイコントラストを切り替える", 2, function () {
					update({ high_contrast: !settings.high_contrast });
				}, settings.high_contrast),
				row(s, "motion", "動きを減らす", settings.reduce_motion ? "ON" : "OFF", "動きを減らすを切り替える", 2, function () {
					update({ reduce_motion: !settings.reduce_motion });
				}, settings.reduce_motion),
			]);
			if (self) {
				// cloud モード。端末の追加と一覧は、持ち主のスマホで行う(SC-13)
				append(grid, [
					el(doc, "h2", "settings__heading", "このテレビ"),
					row(s, "logout", "接続を解除", self.expires_at ? dateTime(new Date(self.expires_at)) + " まで" : "解除するまで", "このテレビの接続を解除する", 2, logout),
				]);
			} else {
				append(grid, [
					el(doc, "h2", "settings__heading", "スマホ"),
					row(s, "pair", "スマホを接続", pin ? "PIN を表示中" : null, "PIN を表示する", 2, issuePin),
				]);
			}
			var side = el(doc, "div", "settings-side");
			if (pin) {
				side.appendChild(
					append(el(doc, "div", "pin"), [
						el(doc, "p", "pin__label", "スマホで次の URL を開き、PIN を入力してください"),
						el(doc, "p", "pin__url num", pin.url),
						el(doc, "p", "pin__code num", pin.pin.split("").join(" ")),
						el(doc, "p", "pin__rest num", restText()),
					]),
				);
			}
			if (!self) {
				grid.appendChild(el(doc, "h2", "settings__heading", "接続中のスマホ"));
				if (!clients || !clients.length) {
					grid.appendChild(el(doc, "p", "list-empty", "接続中のスマホはありません"));
				}
			}
			(clients || []).forEach(function (c) {
				var last = c.last_used_at ? "最後に使った時刻 " + hhmm(new Date(c.last_used_at)) : "";
				grid.appendChild(
					row(s, "client-" + c.id, c.name, "解除", "「" + c.name + "」の接続を解除する", 2, function () {
						revoke(c);
					}),
				);
				if (last) {
					grid.lastChild.setAttribute("aria-label", c.name + " " + last + " 解除");
				}
			});
			// 左に設定のボタン、右に PIN(フォーカスは当たらない)。縦に収めるため2列にする
			append(root, [
				append(el(doc, "header", "screen__header"), [el(doc, "h1", "screen__title", "設定")]),
				append(el(doc, "div", "settings-columns"), [grid, side]),
			]);
		},
	});
	return screen;
}
