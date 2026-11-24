/**
 * SC-09 スマホリモコンの PC タブ(設計書 3.5・SEC-06)。上から順に:
 *
 * - 状態:CPU・メモリのメーター(SSE で2秒ごとに更新)、PC 名、接続状態
 * - 音量:スライダー(0〜100)とミュート。指を離したときと、動かしている間は 0.3 秒ごとに送る(API-04)
 * - プレゼン:「前へ」「次へ」「終了」(API-10 slide_prev・slide_next・slide_end)
 * - アプリ:起動を許可したアプリの一覧(API-14)。タップで起動(API-10 app_launch)
 * - 電源:スリープ。確認ダイアログで「実行」を押したときだけ送る(API-10 sleep。SEC-06)
 */

import { append, button, clear, el, feedback } from "./ui.js";

/** スライダーを動かしている間に音量を送る間隔(3.5) */
export var VOLUME_SEND_INTERVAL_MS = 300;

function fmt1(n) {
	return Number(n).toFixed(1);
}

/** 最初に見つかった PC(家電の種類が pc) */
export function findPc(store) {
	return store.get().devices.filter(function (d) {
		return d.type === "pc";
	})[0];
}

/**
 * PC タブを作る。
 * @param {Document} doc
 * @param {object} deps
 * @param {object} deps.api
 * @param {object} deps.store
 * @param {object} deps.message ui.js の createMessage
 * @param {object} deps.dialog ui.js の createConfirm
 * @param {object} [deps.timers] setTimeout・clearTimeout の代わり(テスト用)
 * @param {Navigator} [deps.nav] 振動(テスト用)
 */
export function createPcTab(doc, deps) {
	var api = deps.api;
	var store = deps.store;
	var timers = deps.timers || window;
	var root = doc.getElementById("tab-pc");
	var refs = null; // 作った要素
	var appsFor = null; // アプリの一覧を読み込んだ PC の ID

	// 音量の送信(スライダーを動かしている間)
	var dragging = false;
	var volumeTimer = null;
	var lastSent = null;
	var beforeDrag = null;

	function pc() {
		return findPc(store);
	}

	/** 音量を送る。失敗したら動かす前の値に戻す(8.1) */
	function sendVolume(value) {
		var d = pc();
		if (!d || value === lastSent) {
			return Promise.resolve();
		}
		lastSent = value;
		var prev = beforeDrag;
		return api.updateDeviceState(d.id, { volume: value }).catch(function (err) {
			if (prev !== null) {
				store.applyDeviceState({ id: d.id, state: { volume: prev } });
			}
			deps.message.error(err, d.name);
		});
	}

	function onVolumeInput() {
		var d = pc();
		var value = Number(refs.volume.value);
		if (!dragging) {
			dragging = true;
			beforeDrag = d.state.volume;
			lastSent = d.state.volume;
		}
		refs.volumeValue.textContent = String(value);
		store.applyDeviceState({ id: d.id, state: { volume: value } });
		// 動かしている間は 0.3 秒ごと(最初の1回はすぐ)
		if (!volumeTimer) {
			sendVolume(value);
			volumeTimer = timers.setTimeout(function tick() {
				volumeTimer = null;
				if (dragging) {
					var now = Number(refs.volume.value);
					if (now !== lastSent) {
						sendVolume(now);
						volumeTimer = timers.setTimeout(tick, VOLUME_SEND_INTERVAL_MS);
					}
				}
			}, VOLUME_SEND_INTERVAL_MS);
		}
	}

	/** 指を離したとき:最後の値を送る */
	function onVolumeChange() {
		if (volumeTimer) {
			timers.clearTimeout(volumeTimer);
			volumeTimer = null;
		}
		var value = Number(refs.volume.value);
		var p = sendVolume(value);
		dragging = false;
		beforeDrag = null;
		return p;
	}

	function toggleMute(target) {
		var d = pc();
		var next = !d.state.muted;
		feedback(target, deps.nav);
		store.applyDeviceState({ id: d.id, state: { muted: next } }); // 先に画面を変える
		return api.updateDeviceState(d.id, { muted: next }).catch(function (err) {
			store.applyDeviceState({ id: d.id, state: { muted: !next } });
			deps.message.error(err, d.name);
		});
	}

	function command(target, name, params, done) {
		var d = pc();
		feedback(target, deps.nav);
		return api.runCommand(d.id, name, params).then(
			function () {
				if (done) {
					deps.message.show(done);
				}
			},
			function (err) {
				deps.message.error(err, d.name);
			},
		);
	}

	function sleep(target) {
		return deps.dialog.confirm({ title: "PCをスリープしますか", text: "画面が消え、操作を受け付けなくなります", yesLabel: "実行" }).then(function (ok) {
			if (ok) {
				return command(target, "sleep", {}, "スリープしました");
			}
		});
	}

	function loadApps(d) {
		if (appsFor === d.id || (d.capabilities || []).indexOf("app_launch") === -1) {
			return;
		}
		appsFor = d.id;
		api.getApps(d.id).then(
			function (apps) {
				clear(refs.apps);
				if (!apps.length) {
					refs.apps.appendChild(el(doc, "p", "muted", "起動できるアプリはありません"));
				}
				apps.forEach(function (app) {
					var b = button(doc, "app-button", app.name);
					b.addEventListener("click", function () {
						command(b, "app_launch", { app_id: app.id }, app.name + "を起動しました");
					});
					refs.apps.appendChild(b);
				});
			},
			function (err) {
				appsFor = null;
				deps.message.error(err);
			},
		);
	}

	function section(title, children, className) {
		return append(el(doc, "section", "panel" + (className ? " " + className : "")), [el(doc, "h2", "panel__title", title)].concat(children));
	}

	/** 骨組みを作る(1回だけ)。値は update で入れる */
	function build() {
		clear(root);
		refs = {};
		refs.name = el(doc, "h1", "pc__name");
		refs.status = el(doc, "p", "pc__status");
		refs.cpu = el(doc, "span", "meter__value num");
		refs.cpuBar = el(doc, "span", "meter__fill");
		refs.memory = el(doc, "span", "meter__value num");
		refs.memoryBar = el(doc, "span", "meter__fill");
		function meter(label, value, bar) {
			return append(el(doc, "div", "meter"), [
				append(el(doc, "div", "meter__head"), [el(doc, "span", "meter__label", label), value]),
				append(el(doc, "span", "meter__track"), [bar]),
			]);
		}

		refs.volume = el(doc, "input", "volume__input");
		refs.volume.type = "range";
		refs.volume.min = "0";
		refs.volume.max = "100";
		refs.volume.step = "1";
		refs.volume.setAttribute("aria-label", "音量");
		refs.volume.addEventListener("input", onVolumeInput);
		refs.volume.addEventListener("change", onVolumeChange);
		refs.volumeValue = el(doc, "span", "volume__value num");
		refs.mute = button(doc, "toggle", "ミュート");
		refs.mute.addEventListener("click", function () {
			toggleMute(refs.mute);
		});

		var prev = button(doc, "slide-button", "前へ");
		var next = button(doc, "slide-button slide-button--next", "次へ");
		var end = button(doc, "slide-end", "終了(Esc)");
		prev.addEventListener("click", function () {
			command(prev, "slide_prev", {});
		});
		next.addEventListener("click", function () {
			command(next, "slide_next", {});
		});
		end.addEventListener("click", function () {
			command(end, "slide_end", {});
		});
		refs.apps = append(el(doc, "div", "apps"), [el(doc, "p", "muted", "読み込み中…")]);
		var sleepButton = button(doc, "danger-button", "スリープ");
		sleepButton.addEventListener("click", function () {
			sleep(sleepButton);
		});
		refs.controls = el(doc, "div", "pc__controls");

		append(refs.controls, [
			section("音量", [
				append(el(doc, "div", "volume"), [refs.volume, refs.volumeValue]),
				refs.mute,
			]),
			(refs.slidePanel = section("プレゼン", [
				append(el(doc, "div", "slides"), [prev, next]),
				end,
				el(doc, "p", "panel__note", "スライドショーの開始はMacで行ってください。前面にあるウィンドウ(Keynote・PowerPoint・プレビューなど)に効きます"),
			])),
			(refs.appsPanel = section("アプリ", [refs.apps])),
			(refs.sleepPanel = section("電源", [sleepButton])),
		]);
		append(root, [
			append(el(doc, "header", "pc__header"), [refs.name, refs.status]),
			append(el(doc, "div", "meters"), [meter("CPU", refs.cpu, refs.cpuBar), meter("メモリ", refs.memory, refs.memoryBar)]),
			refs.controls,
		]);
	}

	/** 状態を画面に入れる(SSE・操作のたび) */
	function update() {
		var d = pc();
		if (!d) {
			clear(root);
			refs = null;
			root.appendChild(el(doc, "p", "empty", "PC が登録されていません"));
			return;
		}
		if (!refs) {
			build();
		}
		var st = d.state;
		refs.name.textContent = d.name;
		// ネットワークが切れていても、サーバは Mac の上で動くので操作はできる(#51)
		var cut = d.online && st.network === false;
		refs.status.textContent = !d.online ? "接続できません" : cut ? "ネットワーク切断" : "接続中";
		refs.status.className = "pc__status" + (!d.online || cut ? " is-offline" : " is-online");
		refs.cpu.textContent = fmt1(st.cpu_percent) + "%";
		refs.memory.textContent = fmt1(st.memory_percent) + "%";
		refs.cpuBar.style.setProperty("--value", String(st.cpu_percent / 100));
		refs.memoryBar.style.setProperty("--value", String(st.memory_percent / 100));
		if (!dragging) {
			refs.volume.value = String(st.volume); // 動かしている最中は指の位置を優先する
			refs.volumeValue.textContent = String(st.volume);
		}
		refs.volume.style.setProperty("--value", String(Number(refs.volume.value) / 100));
		refs.mute.classList.toggle("is-on", Boolean(st.muted));
		refs.mute.setAttribute("aria-pressed", String(Boolean(st.muted)));
		refs.mute.textContent = st.muted ? "ミュート中" : "ミュート";
		// PC で使えない操作は出さない(アクセシビリティの許可がなければ slide がない。7.5・9.4)
		var caps = d.capabilities || [];
		refs.slidePanel.hidden = caps.indexOf("slide") === -1;
		refs.appsPanel.hidden = caps.indexOf("app_launch") === -1;
		refs.sleepPanel.hidden = caps.indexOf("sleep") === -1;
		refs.controls.classList.toggle("is-disabled", !d.online);
		Array.prototype.forEach.call(refs.controls.querySelectorAll("button, input"), function (b) {
			b.disabled = !d.online;
		});
		loadApps(d);
	}

	store.subscribe(function (change, payload) {
		var d = pc();
		if (change === "devices" || (change === "device" && d && payload.id === d.id)) {
			update();
		}
	});

	return {
		update: update,
		onVolumeInput: onVolumeInput,
		onVolumeChange: onVolumeChange,
		toggleMute: toggleMute,
		sleep: sleep,
		command: command,
	};
}
