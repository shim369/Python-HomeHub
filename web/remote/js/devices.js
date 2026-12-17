/**
 * SC-09 スマホリモコン(設計書 3.5)。
 *
 * 家電を部屋の順に並べる(ドアホンは最後)。電源・開け閉めのスイッチと、明るさ・設定温度・開き具合の部品をカードに置く。
 * 運転モードなどは、カードを押して開くパネル(sheet.js)で変える。ドアホンは表示だけで、鳴ったら一番上に出す。
 * 画面の下に固定してシーンのボタンを並べる(API-06)。上に稼働中の台数を出す。
 * 家電の状態が変わったときは、その家電のカードだけを書き換える。要素を作り直さないので、押している途中の
 * ボタンが消えず、スイッチと絵の動きも途切れない。
 * 操作は画面を先に変え(楽観的更新)、失敗したら元に戻して画面下部に理由を出す(8.1)。
 */

import { createArt } from "../../shared/js/art.js";
import { icon, isActive, SCENE_UI, shortName, TEMP_MAX, TEMP_MIN, viewOf } from "../../shared/js/looks.js";
import { createSender, SEND_DELAY_MS } from "../../shared/js/sender.js";
import { createSheet, hasSheet } from "./sheet.js";
import { append, button, clear, el, feedback, MESSAGE_MS, slider } from "./ui.js";

/** ドアホンが鳴ってから、来客の表示を一番上に出しておく時間(仮。docs/questions.md Q-PHN-03) */
export var RING_MS = 60 * 1000;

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
	var timers = deps.timers || window;
	var root = doc.getElementById("devices");
	var summary = doc.getElementById("summary");
	var rows = {}; // 家電 ID → その行を今の状態に書き換える関数
	var curtainTargets = {}; // 動いているカーテンの ID → 押した向き(true=開ける)
	var rings = {}; // ドアホンの ID → { at: 最後に鳴った日時, timer: 来客の表示を消すタイマー(出していなければ null) }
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

	/** スイッチがオンか。カーテンは開いていればオンで、動いている間は押した向きを出す */
	function isSwitchOn(device) {
		if (device.type !== "curtain") {
			return Boolean(device.state.power);
		}
		if (!device.state.moving) {
			delete curtainTargets[device.id];
		}
		return device.id in curtainTargets ? curtainTargets[device.id] : device.state.position > 0;
	}

	/**
	 * カーテンを全開(100%)か全閉(0%)にする。開き具合はサーバから届く値で少しずつ変わるので、先に変えるのは
	 * 「動作中」とスイッチの向きだけ。動作中でもサーバに送り、断られたら元に戻して理由を出す(8.1 DEVICE_BUSY)
	 */
	function toggleCurtain(device, target) {
		var before = curtainTargets[device.id];
		var open = !isSwitchOn(device);
		feedback(target, deps.nav);
		curtainTargets[device.id] = open;
		return sender.send(device.id, { position: open ? 100 : 0 }, 0, { moving: true }).then(function (ok) {
			if (!ok) {
				if (before === undefined) {
					delete curtainTargets[device.id];
				} else {
					curtainTargets[device.id] = before;
				}
				if (rows[device.id]) {
					rows[device.id]();
				}
			}
		});
	}

	function runScene(scene, target) {
		feedback(target, deps.nav);
		return api.runScene(scene.id).then(
			function () {
				deps.message.show("「" + scene.name + "」を実行しました");
				if (target) {
					// 結果の文言が出ている間、押したシーンを白くする
					target.classList.add("is-done");
					timers.setTimeout(function () {
						target.classList.remove("is-done");
					}, MESSAGE_MS);
				}
			},
			function (err) {
				// 「device curtain-bedroom is moving」から家電名を出す
				var match = /device (\S+)/.exec(err.message || "");
				var d = match ? store.findDevice(match[1]) : null;
				deps.message.error(err, d ? d.name : "");
			},
		);
	}

	/** 照明のカードの明るさ。動かしている間はまとめて送り、指を離したら待たずに送る */
	function brightnessBar(d) {
		var bar = slider(
			doc,
			"bar",
			d.name + "の明るさ",
			10,
			function (v) {
				sender.send(d.id, { brightness: v }, SEND_DELAY_MS);
			},
			function () {
				sender.flush(d.id);
			},
		);
		return {
			node: bar.node,
			update: function () {
				bar.set(d.state.brightness);
				bar.node.disabled = !d.online;
			},
		};
	}

	/** カーテンのカードの開き具合。指を離したときに1回だけ送る。動かしている間は、届いた値でつまみを動かさない */
	function positionBar(d, number) {
		var dragging = false;
		var bar = slider(
			doc,
			"bar",
			d.name + "の開き具合",
			0,
			function (v) {
				dragging = true;
				if (d.state.position > 0) {
					number.textContent = String(v); // 閉まっているときは「閉」のまま
				}
			},
			function (v) {
				dragging = false;
				delete curtainTargets[d.id];
				sender.send(d.id, { position: v }, 0, { moving: true });
			},
		);
		return {
			node: bar.node,
			update: function () {
				if (!dragging) {
					bar.set(d.state.position);
				}
				bar.node.disabled = !d.online;
			},
		};
	}

	/** エアコンのカードの設定温度 −/+。オフのときは設定温度がカードに出ないので押せない(パネルでは変えられる) */
	function temperatureButtons(d) {
		function step(name, label, delta) {
			var b = append(button(doc, "temp__step"), [icon(doc, name)]);
			b.setAttribute("aria-label", d.name + "の" + label);
			b.addEventListener("click", function () {
				var next = Math.max(TEMP_MIN, Math.min(TEMP_MAX, d.state.target_temp + delta));
				feedback(b, deps.nav);
				if (next !== d.state.target_temp) {
					sender.send(d.id, { target_temp: next }, SEND_DELAY_MS);
				}
			});
			return b;
		}
		var minus = step("minus", "設定温度を下げる", -0.5);
		var plus = step("plus", "設定温度を上げる", 0.5);
		return {
			node: append(el(doc, "div", "temp"), [minus, plus]),
			update: function () {
				var locked = !d.online || !d.state.power;
				minus.disabled = locked || d.state.target_temp <= TEMP_MIN;
				plus.disabled = locked || d.state.target_temp >= TEMP_MAX;
			},
		};
	}

	function createControl(d, number) {
		switch (d.type) {
			case "light":
				return brightnessBar(d);
			case "aircon":
				return temperatureButtons(d);
			case "curtain":
				return positionBar(d, number);
			default:
				return null;
		}
	}

	/** 家電1つのカードを作る。中身は rows[id] で書き換える */
	function deviceRow(d, roomName) {
		var number = el(doc, "span", "device__number");
		var unit = el(doc, "span", "device__unit");
		var value = append(el(doc, "span", "device__value"), [number, unit]);
		var note = el(doc, "span", "device__note");
		var control = createControl(d, number);
		var power = null;
		if (d.type === "curtain" || (d.state && "power" in d.state)) {
			power = button(doc, "power");
			power.setAttribute("aria-label", d.name + (d.type === "curtain" ? "の開け閉め" : "の電源"));
			power.addEventListener("click", function () {
				(d.type === "curtain" ? toggleCurtain : togglePower)(d, power);
			});
		}
		var title = append(el(doc, "div", "device__title"), [
			el(doc, "span", "device__room", roomName),
			el(doc, "span", "device__name", shortName(d, roomName)),
		]);
		var row = append(el(doc, "li", "device hue-" + d.type), [
			createArt(doc, d.type, "device__art"),
			append(el(doc, "div", "device__body"), [append(el(doc, "div", "device__head"), [title, power]), value, note, control && control.node]),
		]);
		// カード全体に重ねる透明なボタン。スイッチやつまみはこの上に置く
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
			if (power) {
				power.setAttribute("aria-pressed", String(isSwitchOn(d)));
				power.disabled = !d.online;
			}
			if (control) {
				control.update();
			}
		};
		rows[d.id]();
		return row;
	}

	/** 鳴ってからまだ間もないか。画面を開いた時点で鳴っていた分に使う */
	function isRecent(at) {
		return Math.abs(Date.now() - new Date(at).getTime()) < RING_MS;
	}

	/**
	 * ドアホンのカードを作る。鳴ったら(last_ring_at が変わったら)来客の表示にして一番上へ出し、
	 * 「確認」を押すか RING_MS がたつと元に戻す
	 */
	function doorbellRow(d) {
		var name = el(doc, "span", "device__name");
		var note = el(doc, "span", "device__note");
		var body = append(el(doc, "div", "device__body"), [name, note]);
		body.setAttribute("aria-live", "polite");
		var row = append(el(doc, "li", "device hue-" + d.type), [createArt(doc, d.type, "device__art"), body]);
		var confirm = button(doc, "device__confirm", "確認");
		var ring = rings[d.id] || (rings[d.id] = { at: undefined, timer: null });

		function stop() {
			if (ring.timer) {
				timers.clearTimeout(ring.timer);
				ring.timer = null;
			}
		}
		confirm.addEventListener("click", function () {
			feedback(confirm, deps.nav);
			stop();
			rows[d.id]();
		});

		rows[d.id] = function () {
			var at = d.state.last_ring_at || null;
			if (at !== ring.at) {
				var rang = at && (ring.at === undefined ? isRecent(at) : true);
				stop();
				ring.at = at;
				if (rang) {
					ring.timer = timers.setTimeout(function () {
						ring.timer = null;
						if (rows[d.id]) {
							rows[d.id]();
						}
					}, RING_MS);
				}
			}
			var ringing = Boolean(ring.timer) && d.online;
			var view = viewOf(d);
			row.classList.toggle("is-offline", !d.online);
			row.classList.toggle("is-on", ringing);
			row.classList.toggle("is-ringing", ringing);
			name.textContent = ringing ? "玄関に来客です" : d.name;
			note.textContent = ringing ? "ドアホンが鳴りました" : view.label + view.note;
			if (ringing && !confirm.parentNode) {
				row.appendChild(confirm);
			} else if (!ringing && confirm.parentNode) {
				row.removeChild(confirm);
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
		var cards = [];
		var doorbells = [];
		state.rooms.forEach(function (room) {
			state.devices.forEach(function (d) {
				if (d.room_id !== room.id) {
					return;
				}
				if (d.type === "doorbell") {
					doorbells.push(doorbellRow(d));
				} else {
					cards.push(deviceRow(d, room.name));
				}
			});
		});
		if (cards.length + doorbells.length) {
			root.appendChild(append(el(doc, "ul", "devices"), cards.concat(doorbells)));
		}
		if (state.scenes.length) {
			var scenes = append(el(doc, "section", "scenes"), state.scenes.map(sceneButton));
			scenes.setAttribute("aria-label", "シーン");
			root.appendChild(scenes);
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
