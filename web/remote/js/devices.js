/**
 * SC-09 スマホリモコンの家電タブ(設計書 3.5)。
 *
 * 部屋ごとに家電を並べ、電源の ON/OFF だけを操作できる(電源のある照明・エアコン)。細かい操作は TV で行う。
 * 下にシーンのボタンを並べる(API-06)。
 * 操作は画面を先に変え(楽観的更新)、失敗したら元に戻して画面下部に理由を出す(8.1)。
 */

import { append, button, clear, el, feedback } from "./ui.js";

/** 家電の状態を短い文字にする */
export function statusText(device) {
	var s = device.state || {};
	if (!device.online) {
		return "接続できません";
	}
	switch (device.type) {
		case "light":
			return s.power ? "ON · 明るさ " + s.brightness + "%" : "OFF";
		case "aircon":
			return s.power ? "ON · " + Number(s.target_temp).toFixed(1) + "℃" : "OFF · 室温 " + Number(s.current_temp).toFixed(1) + "℃";
		case "curtain":
			return s.moving ? "動作中" : "開き具合 " + s.position + "%";
		case "pc":
			return "オンライン";
		default:
			return "待機中";
	}
}

/**
 * 家電タブを作る。
 * @param {Document} doc
 * @param {object} deps
 * @param {object} deps.api
 * @param {object} deps.store
 * @param {object} deps.message ui.js の createMessage
 * @param {Navigator} [deps.nav] 振動(テスト用)
 */
export function createDevicesTab(doc, deps) {
	var api = deps.api;
	var store = deps.store;
	var root = doc.getElementById("tab-devices");

	function togglePower(device, target) {
		var next = !device.state.power;
		feedback(target, deps.nav);
		store.applyDeviceState({ id: device.id, state: { power: next } }); // 先に画面を変える
		return api.updateDeviceState(device.id, { power: next }).catch(function (err) {
			store.applyDeviceState({ id: device.id, state: { power: !next } });
			if (err && err.code === "DEVICE_OFFLINE") {
				store.applyDeviceState({ id: device.id, state: {}, online: false });
			}
			deps.message.error(err, device.name);
		});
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

	function deviceRow(d) {
		var hasPower = d.state && "power" in d.state;
		var row = append(el(doc, "li", "device" + (d.online ? "" : " is-offline")), [
			append(el(doc, "div", "device__body"), [el(doc, "span", "device__name", d.name), el(doc, "span", "device__status", statusText(d))]),
		]);
		if (hasPower) {
			var b = button(doc, "power" + (d.state.power ? " is-on" : ""), d.state.power ? "ON" : "OFF");
			b.setAttribute("aria-pressed", String(Boolean(d.state.power)));
			b.setAttribute("aria-label", d.name + "の電源");
			b.disabled = !d.online;
			b.addEventListener("click", function () {
				togglePower(d, b);
			});
			row.appendChild(b);
		}
		return row;
	}

	function render() {
		var state = store.get();
		clear(root);
		state.rooms.forEach(function (room) {
			var list = state.devices.filter(function (d) {
				return d.room_id === room.id;
			});
			if (!list.length) {
				return;
			}
			root.appendChild(
				append(el(doc, "section", "panel"), [el(doc, "h2", "panel__title", room.name), append(el(doc, "ul", "devices"), list.map(deviceRow))]),
			);
		});
		var scenes = el(doc, "div", "scenes");
		state.scenes.forEach(function (scene) {
			var b = button(doc, "scene-button", scene.name);
			b.addEventListener("click", function () {
				runScene(scene, b);
			});
			scenes.appendChild(b);
		});
		root.appendChild(append(el(doc, "section", "panel"), [el(doc, "h2", "panel__title", "シーン"), scenes]));
	}

	store.subscribe(function (change, payload) {
		// CPU・メモリは2秒ごとに届くので、PC の変化では描き直さない(表示が変わらないため)
		if (change === "device" && payload.type === "pc") {
			return;
		}
		if (change === "device" || change === "devices" || change === "rooms" || change === "scenes") {
			render();
		}
	});

	return { render: render, togglePower: togglePower, runScene: runScene };
}
