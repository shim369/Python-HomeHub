/**
 * SC-13 端末の管理(設計書 3.5・5.6。cloud モード)。
 *
 * - 持ち主:テレビやほかのスマホに出たコードを入れて承認する。端末の一覧を見て、解除する
 * - 承認された端末:自分の接続を解除するだけ
 */

import { dateTime } from "../../shared/js/dom.js";
import { formatCode } from "../../shared/js/device-auth.js";
import { append, button, clear, el, errorMessage, feedback } from "./ui.js";

/** つないでおく期間(5.6) */
export var DURATIONS = [
	["4h", "4時間"],
	["24h", "24時間"],
	["forever", "解除するまで"],
];

/** 承認したあと、端末が受け取りに来る(5秒ごと)のを待って一覧を取り直すまでの時間 */
export var REFRESH_MS = 6000;

var KINDS = { tv: "テレビ", phone: "スマホ" };

/** いつまで使えるか */
export function expiryText(expiresAt) {
	return expiresAt ? dateTime(new Date(expiresAt)) + " まで" : "解除するまで";
}

/**
 * @param {Document} doc
 * @param {object} deps
 * @param {object} deps.api
 * @param {object} deps.message ui.js の createMessage
 * @param {function()} deps.onLogout 自分の接続を解除したとき
 * @param {function(string): boolean} [deps.confirm] 確認(テスト用)
 * @param {object} [deps.timers] setTimeout の代わり(テスト用)
 * @param {Navigator} [deps.nav] 振動(テスト用)
 */
export function createClientsScreen(doc, deps) {
	var api = deps.api;
	var timers = deps.timers || window;
	var confirm = deps.confirm || window.confirm.bind(window);
	var openButton = doc.getElementById("clients-open");
	var root = doc.getElementById("clients");
	var body = root.querySelector(".clients__body");
	var behind = [doc.querySelector(".top"), doc.getElementById("devices")];
	var me = null;
	var addBox = null;
	var listBox = null;

	function fail(err) {
		if (err && err.code !== "UNAUTHORIZED") {
			deps.message.error(err);
		}
	}

	// ---------------------------------------------------------------- 端末の追加(持ち主だけ)

	function renderCodeForm() {
		var form = el(doc, "form", "clients__form");
		var input = el(doc, "input", "field__input field__input--pin num");
		input.inputMode = "numeric";
		input.maxLength = 7; // 「123 456」と区切って入れてもよい
		input.autocomplete = "off";
		input.setAttribute("aria-label", "画面に出ている6桁のコード");
		var submit = button(doc, "primary-button", "確認する");
		submit.type = "submit";
		submit.disabled = true;
		var error = el(doc, "p", "clients__error");
		error.setAttribute("role", "alert");
		function digits() {
			return input.value.replace(/\D/g, "").slice(0, 6);
		}
		input.addEventListener("input", function () {
			if (digits() !== input.value) {
				input.value = digits();
			}
			submit.disabled = digits().length !== 6;
		});
		form.addEventListener("submit", function (event) {
			event.preventDefault();
			var code = digits();
			if (code.length !== 6) {
				return;
			}
			submit.disabled = true;
			error.textContent = "";
			api.lookupDeviceAuth(code).then(
				function (device) {
					renderDecision(code, device);
				},
				function (err) {
					submit.disabled = false;
					error.textContent = err && err.code === "NOT_FOUND" ? "コードが違うか、期限が切れています" : errorMessage(err);
				},
			);
		});
		append(clear(addBox), [
			el(doc, "h3", "panel__title", "端末を追加"),
			append(form, [el(doc, "p", "clients__text", "テレビやスマホに出ている6桁のコードを入れてください"), input, error, submit]),
		]);
	}

	/** 承認するかを決める。期間はテレビなら4時間、スマホなら「解除するまで」を先に選んでおく(Q-AUTH-01) */
	function renderDecision(code, device) {
		var kind = KINDS[device.kind] || "端末";
		var name = el(doc, "input", "field__input");
		name.maxLength = 50;
		name.value = kind;
		name.setAttribute("aria-label", "端末の名前");
		var duration = device.kind === "tv" ? "4h" : "forever";
		var choices = DURATIONS.map(function (d) {
			var b = button(doc, "duration", d[1]);
			b.addEventListener("click", function () {
				duration = d[0];
				mark();
			});
			return { value: d[0], node: b };
		});
		function mark() {
			choices.forEach(function (c) {
				c.node.setAttribute("aria-pressed", String(c.value === duration));
			});
		}
		mark();
		var yes = button(doc, "primary-button", "承認する");
		var no = button(doc, "secondary-button", "拒否する");
		function decide(approve, target) {
			feedback(target, deps.nav);
			yes.disabled = no.disabled = true;
			api.decideDeviceAuth({ user_code: code, approve: approve, name: name.value.trim() || null, duration: duration }).then(
				function () {
					deps.message.show(approve ? "承認しました。まもなくつながります" : "拒否しました");
					renderCodeForm();
					if (approve) {
						timers.setTimeout(loadList, REFRESH_MS);
					}
				},
				function (err) {
					if (err && err.code === "NOT_FOUND") {
						deps.message.show("コードの期限が切れました。新しいコードを入れてください", "error");
						renderCodeForm();
						return;
					}
					yes.disabled = no.disabled = false;
					fail(err);
				},
			);
		}
		yes.addEventListener("click", function () {
			decide(true, yes);
		});
		no.addEventListener("click", function () {
			decide(false, no);
		});
		append(clear(addBox), [
			el(doc, "h3", "panel__title", kind + "を追加しますか"),
			append(el(doc, "div", "clients__form"), [
				el(doc, "p", "clients__code num", formatCode(code)),
				el(doc, "p", "clients__text", dateTime(new Date(device.created_at)) + " にコードを出した" + kind + "です。目の前の画面と同じコードのときだけ承認してください"),
				append(el(doc, "label", "field"), [el(doc, "span", "field__label", "名前"), name]),
				append(el(doc, "div", "field"), [
					el(doc, "span", "field__label", "つないでおく期間(共用のテレビは短めに)"),
					append(el(doc, "div", "durations"), choices.map(function (c) {
						return c.node;
					})),
				]),
				yes,
				no,
			]),
		]);
	}

	// ---------------------------------------------------------------- 一覧

	function revoke(c) {
		if (!confirm("「" + c.name + "」の接続を解除しますか")) {
			return;
		}
		api.revokePairedClient(c.id).then(function () {
			deps.message.show("「" + c.name + "」の接続を解除しました");
			loadList();
		}, fail);
	}

	function loadList() {
		if (root.hidden || me.role !== "owner") {
			return Promise.resolve();
		}
		return api.getPairedClients().then(function (list) {
			append(clear(listBox), [
				el(doc, "h3", "panel__title", "つないでいる端末"),
				append(el(doc, "ul", "clients__list"), list.map(function (c) {
					var own = c.id === me.id;
					var off = own ? null : button(doc, "secondary-button", "解除");
					if (off) {
						off.setAttribute("aria-label", c.name + "の接続を解除");
						off.addEventListener("click", function () {
							revoke(c);
						});
					}
					return append(el(doc, "li", "client"), [
						append(el(doc, "div", "client__body"), [
							el(doc, "span", "client__name", c.name),
							el(doc, "span", "client__note", own ? "この端末(持ち主)" : (KINDS[c.kind] || "端末") + "・" + expiryText(c.expires_at)),
						]),
						off,
					]);
				})),
			]);
		}, fail);
	}

	function logout() {
		if (!confirm("この端末の接続を解除しますか。もう一度使うには、" + (me.role === "owner" ? "合言葉" : "持ち主の承認") + "が必要です")) {
			return;
		}
		api.logout().then(deps.onLogout, fail);
	}

	function open() {
		root.hidden = false;
		behind.forEach(function (n) {
			n.hidden = true;
		});
		clear(body);
		addBox = el(doc, "section", "panel");
		listBox = el(doc, "section", "panel");
		var own = button(doc, "secondary-button", "この端末の接続を解除");
		own.addEventListener("click", logout);
		if (me.role === "owner") {
			append(body, [addBox, listBox]);
			renderCodeForm();
			loadList();
		} else {
			append(body, [el(doc, "p", "clients__text", "この端末は「" + me.name + "」としてつながっています(" + expiryText(me.expires_at) + ")")]);
		}
		body.appendChild(own);
	}

	function close() {
		root.hidden = true;
		behind.forEach(function (n) {
			n.hidden = false;
		});
	}

	openButton.addEventListener("click", open);
	root.querySelector(".clients__close").addEventListener("click", close);

	return {
		/** cloud モードで、つないだ端末が分かったら「端末」ボタンを出す */
		setClient: function (client) {
			me = client;
			openButton.hidden = !client;
		},
		close: close,
	};
}
