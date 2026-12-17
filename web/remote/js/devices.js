/**
 * SC-09 スマホリモコン(設計書 3.5)。
 *
 * 部屋ごとに家電を並べる。照明・エアコンは電源、カーテンは「開ける」「閉める」をカードに置き、明るさ・温度などは
 * カードを押して開くパネル(sheet.js)で変える。ドアホンは表示だけ。
 * 下にシーンのボタンを並べる(API-06)。上に稼働中の台数を出す。
 * 家電の状態が変わったときは、その家電のカードだけを書き換える。要素を作り直さないので、押している途中の
 * ボタンが消えず、スイッチと絵の動きも途切れない。
 * 操作は画面を先に変え(楽観的更新)、失敗したら元に戻して画面下部に理由を出す(8.1)。
 */

import { createArt } from "../../shared/js/art.js";
import { icon, isActive, SCENE_UI, shortName, viewOf } from "../../shared/js/looks.js";
import { createSender } from "../../shared/js/sender.js";
import { createSheet, hasSheet } from "./sheet.js";
import { append, button, clear, el, feedback } from "./ui.js";

/**
 * 家電とシーンの一覧を作る。
 * @param {Document} doc
 * @param {object} deps
 * @param {object} deps.api
 * @param {object} deps.store
 * @param {object} deps.message ui.js の createMessage
 * @param {Navigator} [deps.nav] 振動(テスト用)
 * @param {object} [deps.timers] setTimeout・clearTimeout の代わり(テスト用)
 */
export function createDevicesPanel(doc, deps) {
	var api = deps.api;
	var store = deps.store;
	var root = doc.getElementById("devices");
	var summary = doc.getElementById("summary");
	var rows = {}; // 家電 ID → その行を今の状態に書き換える関数
	var sender = createSender({
		api: api,
		store: store,
		timers: deps.timers,
		onError: function (err, name) {
			deps.message.error(err, name);
		},
	});
	var sheet = createSheet(doc, { store: store, sender: sender, message: deps.message, nav: deps.nav });

	function togglePower(device, target) {
		feedback(target, deps.nav);
		return sender.send(device.id, { power: !device.state.power });
	}

	/** カーテンを動かす。開き具合はサーバから届く値で少しずつ変わるので、先に変えるのは「動作中」だけ */
	function moveCurtain(device, position, target) {
		feedback(target, deps.nav);
		return sender.send(device.id, { position: position }, 0, { moving: true });
	}

	function runScene(scene, target) {
		feedback(target, deps.nav);
		return api.runScene(scene.id).then(
			function () {
				deps.message.show("「" + scene.name + "」を実行しました");
			},
			function (err) {
				// 「device curtain-bedroom is moving」から家電名を出す
				var match = /device (\S+)/.exec(err.message || "");
				var d = match ? store.findDevice(match[1]) : null;
				deps.message.error(err, d ? d.name : "");
			},
		);
	}

	/** 家電1つのカードを作る。中身は rows[id] で書き換える */
	function deviceRow(d, roomName) {
		var number = el(doc, "span", "device__number");
		var unit = el(doc, "span", "device__unit");
		var value = append(el(doc, "span", "device__value"), [number, unit]);
		var note = el(doc, "span", "device__note");
		var row = append(el(doc, "li", "device hue-" + d.type), [
			createArt(doc, d.type, "device__art"),
			append(el(doc, "div", "device__body"), [el(doc, "span", "device__name", shortName(d, roomName)), value, note]),
		]);
		// カード全体に重ねる透明なボタン。電源などのボタンはこの上に置く
		var open = null;
		if (hasSheet(d)) {
			open = button(doc, "device__open");
			open.setAttribute("aria-label", d.name + "を細かく操作する");
			open.setAttribute("aria-haspopup", "dialog");
			open.addEventListener("click", function () {
				sheet.open(d.id, open);
			});
			row.insertBefore(open, row.firstChild);
		}
		var moves = [];
		if (d.type === "curtain") {
			moves = [["開ける", 100], ["閉める", 0]].map(function (m) {
				var b = button(doc, "move", m[0]);
				b.setAttribute("aria-label", d.name + "を" + m[0]);
				b.addEventListener("click", function () {
					moveCurtain(d, m[1], b);
				});
				return b;
			});
			row.appendChild(append(el(doc, "div", "moves"), moves));
		}
		var power = null;
		if (d.state && "power" in d.state) {
			power = button(doc, "power");
			power.setAttribute("aria-label", d.name + "の電源");
			power.addEventListener("click", function () {
				togglePower(d, power);
			});
			row.appendChild(power);
		}

		rows[d.id] = function () {
			var view = viewOf(d);
			row.classList.toggle("is-offline", !d.online);
			row.classList.toggle("is-on", isActive(d));
			row.classList.toggle("is-heat", d.type === "aircon" && d.state.mode === "heat");
			row.style.setProperty("--level", String(view.level));
			number.textContent = view.value;
			unit.textContent = view.unit;
			value.classList.toggle("is-number", view.unit !== "");
			note.textContent = view.label + view.note;
			if (open) {
				open.disabled = !d.online;
			}
			moves.forEach(function (b) {
				b.disabled = !d.online;
				// 動作中は薄くする。押されたらサーバに送り、断られたら理由を出す(8.1 DEVICE_BUSY)
				b.classList.toggle("is-busy", Boolean(d.state.moving));
			});
			if (power) {
				power.setAttribute("aria-pressed", String(Boolean(d.state.power)));
				power.disabled = !d.online;
			}
		};
		rows[d.id]();
		return row;
	}

	function sceneButton(scene) {
		var look = SCENE_UI[scene.id] || { icon: "play", desc: "" };
		var b = append(button(doc, "scene-button"), [
			icon(doc, look.icon),
			el(doc, "span", "scene-button__name", scene.name),
			look.desc ? el(doc, "span", "scene-button__desc", look.desc) : null,
		]);
		b.addEventListener("click", function () {
			runScene(scene, b);
		});
		return b;
	}

	/** 「4台中1台が稼働中」(数え方は 3.3 と同じ) */
	function renderSummary() {
		var list = store.get().devices;
		summary.textContent = list.length ? list.length + "台中" + list.filter(isActive).length + "台が稼働中" : "";
	}

	function render() {
		var state = store.get();
		clear(root);
		rows = {};
		renderSummary();
		state.rooms.forEach(function (room) {
			var list = state.devices.filter(function (d) {
				return d.room_id === room.id;
			});
			if (!list.length) {
				return;
			}
			root.appendChild(
				append(el(doc, "section", "panel"), [el(doc, "h2", "panel__title", room.name), append(el(doc, "ul", "devices"), list.map(function (d) {
					return deviceRow(d, room.name);
				}))]),
			);
		});
		if (state.scenes.length) {
			root.appendChild(
				append(el(doc, "section", "panel panel--scenes"), [
					el(doc, "h2", "panel__title", "シーン"),
					append(el(doc, "div", "scenes"), state.scenes.map(sceneButton)),
				]),
			);
		}
	}

	store.subscribe(function (change, payload) {
		if (change === "device" && rows[payload.id]) {
			rows[payload.id]();
			renderSummary();
		} else if (change === "devices" || change === "rooms" || change === "scenes") {
			render();
		}
	});

	return { render: render, runScene: runScene, closeSheet: sheet.close };
}
