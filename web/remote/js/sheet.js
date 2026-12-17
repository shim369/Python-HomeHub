/**
 * SC-09 の操作パネル(設計書 3.5)。家電のカードを押すと画面の下から開く。
 *
 * | 家電 | 部品 |
 * | --- | --- |
 * | 照明 | 明るさ(10%ずつ) |
 * | エアコン | 設定温度 −/+(0.5℃ずつ)、運転モード |
 * | カーテン | 開き具合(10%ずつ。指を離したときに送る) |
 *
 * 部品は開いたときに1回だけ作り、状態が変わったら値だけを書き換える。動かしている途中のつまみが
 * 作り直されて、指から離れてしまわないように。
 */

import { AIRCON_MODES, icon, TEMP_MAX, TEMP_MIN } from "../../shared/js/looks.js";
import { SEND_DELAY_MS } from "../../shared/js/sender.js";
import { append, button, clear, el, feedback } from "./ui.js";

/** パネルで操作できる家電か(ドアホンは表示だけ) */
export function hasSheet(device) {
	return device.type === "light" || device.type === "aircon" || device.type === "curtain";
}

/**
 * @param {Document} doc
 * @param {object} deps
 * @param {object} deps.store
 * @param {object} deps.sender shared/js/sender.js
 * @param {object} deps.message ui.js の createMessage
 * @param {Navigator} [deps.nav] 振動(テスト用)
 */
export function createSheet(doc, deps) {
	var store = deps.store;
	var sender = deps.sender;
	var root = doc.getElementById("sheet");
	var panel = root.querySelector(".sheet__panel");
	var title = doc.getElementById("sheet-title");
	var body = root.querySelector(".sheet__body");
	var closeButton = root.querySelector(".sheet__close");
	var behind = [doc.querySelector(".top"), doc.getElementById("devices")];
	var deviceId = null;
	var opener = null;
	var update = null; // 部品の値を今の状態に合わせる関数

	/** 大きな数字と単位 */
	function reading(unit) {
		var number = el(doc, "span", "reading__number");
		return { node: append(el(doc, "p", "reading"), [number, el(doc, "span", "reading__unit", unit)]), number: number };
	}

	/** つまみを左右に動かす部品。onInput は動かしている間、onChange は指を離したとき */
	function slider(label, min, max, onInput, onChange) {
		var input = el(doc, "input", "range");
		input.type = "range";
		input.min = String(min);
		input.max = String(max);
		input.step = "10";
		input.setAttribute("aria-label", label);
		function set(value) {
			input.value = String(value);
			input.style.setProperty("--fill", String((value - min) / (max - min)));
			input.setAttribute("aria-valuetext", value + "%");
		}
		input.addEventListener("input", function () {
			set(Number(input.value));
			onInput(Number(input.value));
		});
		input.addEventListener("change", function () {
			onChange(Number(input.value));
		});
		return { node: input, set: set };
	}

	function buildLight(id) {
		var value = reading("%");
		var note = el(doc, "p", "sheet__note");
		var range = slider(
			"明るさ",
			10,
			100,
			function (v) {
				sender.send(id, { brightness: v }, SEND_DELAY_MS);
			},
			function () {
				sender.flush(id); // 指を離したら待たずに送る
			},
		);
		append(body, [el(doc, "p", "sheet__label", "明るさ"), value.node, range.node, note]);
		return function (s) {
			value.number.textContent = String(s.brightness);
			range.set(s.brightness);
			note.textContent = s.power ? "" : "今はオフです。次に点けたとき、この明るさになります";
		};
	}

	function buildCurtain(id) {
		var dragging = false;
		var label = el(doc, "p", "sheet__label");
		var value = reading("%");
		var range = slider(
			"開き具合",
			0,
			100,
			function (v) {
				dragging = true;
				value.number.textContent = String(v);
			},
			function (v) {
				dragging = false;
				sender.send(id, { position: v }, 0, { moving: true });
			},
		);
		append(body, [label, value.node, range.node, append(el(doc, "p", "range-ends"), [el(doc, "span", null, "閉"), el(doc, "span", null, "全開")])]);
		return function (s) {
			label.textContent = s.moving ? "動作中" : "開き具合";
			if (!dragging) {
				value.number.textContent = String(s.position);
				range.set(s.position);
			}
		};
	}

	function buildAircon(id) {
		var value = reading("°");
		var room = el(doc, "p", "sheet__note");
		function stepButton(name, label, delta) {
			var b = append(button(doc, "step"), [icon(doc, name)]);
			b.setAttribute("aria-label", label);
			b.addEventListener("click", function () {
				var d = store.findDevice(id);
				var next = Math.max(TEMP_MIN, Math.min(TEMP_MAX, d.state.target_temp + delta));
				feedback(b, deps.nav);
				if (next !== d.state.target_temp) {
					sender.send(id, { target_temp: next }, SEND_DELAY_MS);
				}
			});
			return b;
		}
		var minus = stepButton("minus", "設定温度を下げる", -0.5);
		var plus = stepButton("plus", "設定温度を上げる", 0.5);
		var modes = Object.keys(AIRCON_MODES).map(function (mode) {
			var b = button(doc, "mode", AIRCON_MODES[mode]);
			b.addEventListener("click", function () {
				feedback(b, deps.nav);
				sender.send(id, { mode: mode });
			});
			return { mode: mode, node: b };
		});
		var group = append(el(doc, "div", "modes"), modes.map(function (m) {
			return m.node;
		}));
		group.setAttribute("role", "group");
		group.setAttribute("aria-label", "運転モード");
		append(body, [el(doc, "p", "sheet__label", "設定温度"), append(el(doc, "div", "stepper"), [minus, value.node, plus]), room, group]);
		return function (s) {
			value.number.textContent = Number(s.target_temp).toFixed(1);
			minus.disabled = s.target_temp <= TEMP_MIN;
			plus.disabled = s.target_temp >= TEMP_MAX;
			room.textContent = "室温 " + Number(s.current_temp).toFixed(1) + "°" + (s.power ? "" : "(今はオフです)");
			modes.forEach(function (m) {
				m.node.setAttribute("aria-pressed", String(s.mode === m.mode));
			});
			panel.classList.toggle("is-heat", s.mode === "heat");
		};
	}

	var BUILD = { light: buildLight, aircon: buildAircon, curtain: buildCurtain };

	function open(id, from) {
		var d = store.findDevice(id);
		if (!d || !d.online || !hasSheet(d)) {
			return;
		}
		deviceId = id;
		opener = from || null;
		panel.className = "sheet__panel hue-" + d.type;
		title.textContent = d.name;
		clear(body);
		update = BUILD[d.type](id);
		update(d.state);
		root.hidden = false;
		doc.documentElement.classList.add("has-sheet"); // 後ろの画面をスクロールさせない
		behind.forEach(function (n) {
			n.setAttribute("inert", ""); // 後ろの画面を押せないようにする
		});
		closeButton.focus();
	}

	function close() {
		if (!deviceId) {
			return;
		}
		var id = deviceId;
		deviceId = null;
		update = null;
		root.hidden = true;
		doc.documentElement.classList.remove("has-sheet");
		behind.forEach(function (n) {
			n.removeAttribute("inert");
		});
		if (opener) {
			opener.focus();
			opener = null;
		}
		sender.flush(id); // まだ送っていない変更を送る
	}

	closeButton.addEventListener("click", close);
	root.querySelector(".sheet__backdrop").addEventListener("click", close);
	doc.addEventListener("keydown", function (e) {
		if (e.key === "Escape") {
			close();
		}
	});

	store.subscribe(function (change) {
		if (!deviceId || (change !== "device" && change !== "devices")) {
			return;
		}
		var d = store.findDevice(deviceId);
		if (d && d.online) {
			update(d.state);
			return;
		}
		close();
		if (d) {
			deps.message.show(d.name + "に接続できません", "error");
		}
	});

	return { open: open, close: close };
}
