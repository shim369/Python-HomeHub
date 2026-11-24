/**
 * SC-02 家電操作画面(設計書 3.1・3.4・8.1)。
 *
 * 選んだ家電 1 台の状態と操作。家電の種類で部品が変わる。初期フォーカスは電源スイッチ(PC は音量)。
 *
 * | 家電 | 部品 | リモコン操作 |
 * | --- | --- | --- |
 * | 照明 | 電源、明るさスライダー | スライダーの上で ←→ で 10% ずつ |
 * | エアコン | 電源、モード 4 つ、設定温度 −/+、室温 | −/+ で 0.5℃ずつ。連打は 0.5 秒まとめて送信 |
 * | カーテン | 開く・閉じる・50%、開き具合 | 動作中はボタンを無効表示 |
 * | ドアホン | 最後に鳴った日時、履歴 | 表示のみ |
 * | PC | 音量スライダー、ミュート、CPU・メモリ | ←→ で 5 ずつ。スライド・アプリ・スリープはスマホから |
 *
 * 操作は画面を先に変え(楽観的更新)、API-04 が失敗したら元に戻してトーストで知らせる(8.1)。
 */

import { AIRCON_MODES, append, button, clear, dateTime, el, fmt1, icon, showToast, toastError } from "../ui.js";
import { createScreen } from "./base.js";
import { statusOf } from "./home-render.js";

/** 続けて操作したとき、まとめて送るまでの待ち時間(3.4「連打は0.5秒まとめて送信」) */
export var SEND_DELAY_MS = 500;

var TEMP_MIN = 16;
var TEMP_MAX = 30;

function clamp(v, min, max) {
	return Math.max(min, Math.min(max, v));
}

/**
 * 家電操作画面を作る。
 * @param {Document} doc
 * @param {object} deps
 * @param {object} deps.api web/shared/js/api.js
 * @param {object} deps.store web/shared/js/store.js
 * @param {object} [deps.timers] setTimeout・clearTimeout の代わり(テスト用)
 */
export function createDeviceScreen(doc, deps) {
	var api = deps.api;
	var store = deps.store;
	var timers = deps.timers || window;
	var root = doc.getElementById("screen-device");

	var deviceId = null;
	var unsubscribe = null;
	var pending = {}; // まだ送っていない変更
	var before = null; // まとめて送る前の値(失敗したら戻す)
	var sendTimer = null;
	var history = null; // ドアホンの履歴(API-07 の通知)

	function device() {
		return store.findDevice(deviceId);
	}

	/** まとめた変更を API-04 で送る。失敗したら元に戻す */
	function flush() {
		if (sendTimer) {
			timers.clearTimeout(sendTimer);
		}
		sendTimer = null;
		var changes = pending;
		var prev = before;
		var id = deviceId;
		var d = device();
		pending = {};
		before = null;
		if (!Object.keys(changes).length) {
			return Promise.resolve();
		}
		return api.updateDeviceState(id, changes).then(
			function (res) {
				store.applyDeviceState({ id: res.id, state: res.state, updated_at: res.updated_at, online: res.online });
			},
			function (err) {
				store.applyDeviceState({ id: id, state: prev || {} });
				if (err && err.code === "DEVICE_OFFLINE") {
					store.applyDeviceState({ id: id, state: {}, online: false });
				}
				toastError(doc, err, d ? d.name : "");
			},
		);
	}

	/** 変更を画面に先に当て、delay ミリ秒後にまとめて送る */
	function send(changes, delay) {
		var d = device();
		if (!d) {
			return;
		}
		before = before || {};
		Object.keys(changes).forEach(function (k) {
			if (!(k in before)) {
				before[k] = d.state[k];
			}
			pending[k] = changes[k];
		});
		store.applyDeviceState({ id: deviceId, state: changes });
		if (sendTimer) {
			timers.clearTimeout(sendTimer);
		}
		sendTimer = timers.setTimeout(flush, delay || 0);
	}

	// ---------------------------------------------------------------- 部品

	/** 電源などの ON/OFF スイッチ */
	function switchControl(s, key, label, on, onToggle) {
		var b = button(doc, "control switch" + (on ? " is-on" : ""), null, label + "を" + (on ? "OFF" : "ON") + "にする");
		b.setAttribute("data-key", key);
		b.setAttribute("aria-pressed", String(on));
		b.setAttribute("aria-label", label + " " + (on ? "ON" : "OFF"));
		append(b, [el(doc, "span", "control__label", label), el(doc, "span", "switch__state", on ? "ON" : "OFF")]);
		return s.on(b, { enter: onToggle });
	}

	/** スライダー。←→ で step ずつ増減する(4.1) */
	function slider(s, key, label, value, opts) {
		var b = button(doc, "control slider", null, "←→ で" + label + "を変える");
		b.setAttribute("data-key", key);
		b.setAttribute("role", "slider");
		b.setAttribute("aria-label", label);
		b.setAttribute("aria-valuemin", String(opts.min));
		b.setAttribute("aria-valuemax", String(opts.max));
		b.setAttribute("aria-valuenow", String(value));
		var fill = el(doc, "span", "slider__fill");
		fill.style.setProperty("--value", String((value - opts.min) / (opts.max - opts.min)));
		var valueText = el(doc, "span", "slider__value num", value);
		valueText.appendChild(el(doc, "span", "slider__unit", opts.unit || ""));
		append(b, [
			append(el(doc, "span", "slider__head"), [el(doc, "span", "control__label", label), valueText]),
			append(el(doc, "span", "slider__track"), [fill]),
		]);
		return s.on(b, {
			key: function (action) {
				if (action !== "left" && action !== "right") {
					return false; // 上下はフォーカスの移動
				}
				var next = clamp(value + (action === "right" ? opts.step : -opts.step), opts.min, opts.max);
				if (next !== value) {
					opts.onChange(next);
				}
				return true; // 端でもフォーカスは動かさない
			},
		});
	}

	/** 普通のボタン */
	function actionButton(s, key, label, hint, onEnter, extraClass) {
		var b = button(doc, "control control--button" + (extraClass ? " " + extraClass : ""), label, hint);
		b.setAttribute("data-key", key);
		return s.on(b, { enter: onEnter });
	}

	function setSpan(node, span) {
		node.setAttribute("data-span", String(span));
		return node;
	}

	// ---------------------------------------------------------------- 家電ごとの中身

	function renderLight(s, d, body) {
		var st = d.state;
		append(body, [
			switchControl(s, "power", "電源", st.power, function () {
				send({ power: !st.power });
			}),
			slider(s, "brightness", "明るさ", st.brightness, {
				min: 10,
				max: 100,
				step: 10,
				unit: "%",
				onChange: function (v) {
					send({ brightness: v }, SEND_DELAY_MS);
				},
			}),
		]);
	}

	function renderAircon(s, d, body) {
		var st = d.state;
		var power = setSpan(
			switchControl(s, "power", "電源", st.power, function () {
				send({ power: !st.power });
			}),
			4,
		);
		var modes = Object.keys(AIRCON_MODES).map(function (mode) {
			var b = actionButton(s, "mode-" + mode, AIRCON_MODES[mode], AIRCON_MODES[mode] + "にする", function () {
				send({ mode: mode });
			}, "mode" + (st.mode === mode ? " is-selected" : ""));
			b.setAttribute("aria-pressed", String(st.mode === mode));
			return b;
		});
		var temps = append(el(doc, "div", "temp-display"), [
			append(el(doc, "span", "temp-display__target"), [
				el(doc, "span", "control__label", "設定温度"),
				el(doc, "span", "temp-display__value num", fmt1(st.target_temp) + "℃"),
			]),
			append(el(doc, "span", "temp-display__current"), [
				el(doc, "span", "control__label", "室温"),
				el(doc, "span", "num", fmt1(st.current_temp) + "℃"),
			]),
		]);
		function step(delta) {
			var next = clamp(st.target_temp + delta, TEMP_MIN, TEMP_MAX);
			if (next !== st.target_temp) {
				send({ target_temp: next }, SEND_DELAY_MS);
			}
		}
		var minus = setSpan(actionButton(s, "temp-minus", "−", "0.5℃下げる", function () {
			step(-0.5);
		}, "temp-button"), 2);
		var plus = setSpan(actionButton(s, "temp-plus", "+", "0.5℃上げる", function () {
			step(0.5);
		}, "temp-button"), 2);
		minus.setAttribute("aria-label", "設定温度を下げる");
		plus.setAttribute("aria-label", "設定温度を上げる");
		append(body, [power, append(el(doc, "div", "control-row control-row--4"), modes), temps, minus, plus]);
	}

	function renderCurtain(s, d, body) {
		var st = d.state;
		var bar = el(doc, "span", "slider__fill");
		bar.style.setProperty("--value", String(st.position / 100));
		var position = append(el(doc, "div", "position-display"), [
			append(el(doc, "span", "slider__head"), [
				el(doc, "span", "control__label", st.moving ? "動作中" : "開き具合"),
				el(doc, "span", "slider__value num", st.position + "%"),
			]),
			append(el(doc, "span", "slider__track"), [bar]),
		]);
		var targets = [
			["open", "開く", 100],
			["close", "閉じる", 0],
			["half", "50%", 50],
		].map(function (t) {
			var b = actionButton(s, t[0], t[1], "カーテンを" + t[1] + (t[0] === "half" ? "にする" : ""), function () {
				if (st.moving) {
					showToast(doc, "カーテンが動作中です。少し待ってから操作してください"); // 8.1 DEVICE_BUSY
					return;
				}
				send({ position: t[2] });
			}, st.moving ? "is-disabled" : "");
			if (st.moving) {
				b.setAttribute("aria-disabled", "true");
			}
			return b;
		});
		append(body, [position].concat(targets));
	}

	function renderDoorbell(s, d, body) {
		var list = el(doc, "ul", "history");
		if (history === null) {
			list.appendChild(el(doc, "li", "history__empty", "読み込み中…"));
		} else if (!history.length) {
			list.appendChild(el(doc, "li", "history__empty", "まだ鳴っていません"));
		} else {
			history.slice(0, 5).forEach(function (n) {
				list.appendChild(el(doc, "li", "history__item num", dateTime(new Date(n.created_at))));
			});
		}
		var last = d.state.last_ring_at ? dateTime(new Date(d.state.last_ring_at)) : "まだ鳴っていません";
		append(body, [
			append(el(doc, "div", "doorbell-display"), [el(doc, "span", "control__label", "最後に鳴った日時"), el(doc, "span", "doorbell-display__value num", last)]),
			append(el(doc, "div", "history-box"), [el(doc, "p", "control__label", "履歴"), list]),
			actionButton(s, "close", "閉じる", "ホームに戻る", function () {
				deps.router.back();
			}),
		]);
	}

	function renderPc(s, d, body) {
		var st = d.state;
		append(body, [
			slider(s, "volume", "音量", st.volume, {
				min: 0,
				max: 100,
				step: 5,
				onChange: function (v) {
					send({ volume: v }, SEND_DELAY_MS);
				},
			}),
			switchControl(s, "muted", "ミュート", st.muted, function () {
				send({ muted: !st.muted });
			}),
			append(el(doc, "div", "metrics"), [
				append(el(doc, "span", "metrics__item"), [el(doc, "span", "control__label", "CPU"), el(doc, "span", "metrics__value num", fmt1(st.cpu_percent) + "%")]),
				append(el(doc, "span", "metrics__item"), [el(doc, "span", "control__label", "メモリ"), el(doc, "span", "metrics__value num", fmt1(st.memory_percent) + "%")]),
			]),
			el(doc, "p", "device-note", "スライド送り・アプリ起動・スリープは、影響が大きいためスマホから確認付きで操作します"),
		]);
	}

	function renderOffline(s, d, body) {
		append(body, [
			append(el(doc, "div", "device-offline"), [icon(doc, "offline", "device-offline__icon"), el(doc, "p", null, d.name + "に接続できません")]),
			actionButton(s, "reconnect", "再接続", "もう一度つなぐ", function () {
				api.getDevice(d.id).then(
					function (res) {
						store.applyDeviceState({ id: res.id, state: res.state, updated_at: res.updated_at, online: res.online });
						if (!res.online) {
							showToast(doc, d.name + "に接続できません");
						}
					},
					function (err) {
						toastError(doc, err, d.name);
					},
				);
			}),
		]);
	}

	var COLUMNS = { light: 1, aircon: 4, curtain: 3, doorbell: 1, pc: 1 };

	var screen = createScreen(doc, root, {
		columns: function () {
			var d = device();
			return d && d.online ? COLUMNS[d.type] || 1 : 1;
		},
		onClose: function () {
			if (sendTimer) {
				flush(); // 閉じる前に、まだ送っていない変更を送る
			}
			if (unsubscribe) {
				unsubscribe();
				unsubscribe = null;
			}
			deviceId = null;
		},
		render: function (s, params) {
			if (params && params.id && params.id !== deviceId) {
				deviceId = params.id;
				history = null;
				if (unsubscribe) {
					unsubscribe();
				}
				// この家電の状態が変わったら(SSE・楽観的更新)描き直す。フォーカスは同じ部品に残す
				unsubscribe = store.subscribe(function (change, payload) {
					if ((change === "device" && payload.id === deviceId) || change === "devices") {
						s.rerender();
					}
				});
				var d0 = device();
				if (d0 && d0.type === "doorbell") {
					api.getNotifications(false).then(
						function (list) {
							history = list.filter(function (n) {
								return n.device_id === deviceId;
							});
							s.rerender();
						},
						function () {
							history = [];
							s.rerender();
						},
					);
				}
			}
			var d = device();
			clear(root);
			if (!d) {
				return;
			}
			var st = statusOf(d);
			var header = append(el(doc, "header", "screen__header"), [
				append(el(doc, "span", "screen__tile tile tile--" + st.mode), [icon(doc, d.type)]),
				append(el(doc, "div", null), [el(doc, "h1", "screen__title", d.name), el(doc, "p", "screen__sub", st.label)]),
			]);
			var body = el(doc, "div", "device-body device-body--" + (d.online ? d.type : "offline"));
			if (!d.online) {
				renderOffline(s, d, body);
			} else if (d.type === "light") {
				renderLight(s, d, body);
			} else if (d.type === "aircon") {
				renderAircon(s, d, body);
			} else if (d.type === "curtain") {
				renderCurtain(s, d, body);
			} else if (d.type === "doorbell") {
				renderDoorbell(s, d, body);
			} else if (d.type === "pc") {
				renderPc(s, d, body);
			}
			append(root, [header, body]);
		},
	});

	screen.flush = flush;
	return screen;
}
