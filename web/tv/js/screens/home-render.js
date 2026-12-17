/**
 * ホーム画面 SC-01 の描画(設計書 3.3)。
 *
 * API の値(部屋・家電・シーン・天気・未読数)から、カードやタブの要素を作り、書き換える。
 * - 外から来た文字(家電名・部屋名・シーン名)は textContent で入れる。innerHTML は、
 *   shared/js/ の決まった絵(looks.js・art.js)にだけ使う(SEC-07)
 * - すでにある要素は作り直さず中身だけを書き換える。フォーカス中の要素が入れ替わらず、
 *   SSE で状態が変わってもフォーカスの位置が動かない(7.3)
 */

import { createArt } from "../../../shared/js/art.js";
import { isActive, lastRingText, SCENE_UI, shortName, TEMP_MAX, TEMP_MIN, viewOf } from "../../../shared/js/looks.js";
import { AIRCON_MODES, append, el, fmt1, hhmm, ICONS, icon } from "../ui.js";

export { isActive, lastRingText };

/** シーン列に出すシーンの数(3.3:3つ + 「すべて」) */
export var SCENES_ON_HOME = 3;

var WEEKDAYS = ["日", "月", "火", "水", "木", "金", "土"];

/**
 * 子要素を、キーが同じものは使い回して並べ直す。新しいものは作り、なくなったものは消す。
 * @param {HTMLElement} container
 * @param {Array} items
 * @param {function(*): string} keyOf 項目のキー(data-key に入れる)
 * @param {function(*): HTMLElement} create 新しい要素を作る
 * @param {function(HTMLElement, *)} update 要素の中身を項目に合わせる
 */
function reconcile(container, items, keyOf, create, update) {
	var existing = {};
	Array.prototype.forEach.call(container.children, function (child) {
		existing[child.getAttribute("data-key")] = child;
	});
	var keep = [];
	items.forEach(function (item) {
		var key = keyOf(item);
		var node = existing[key];
		if (!node) {
			node = create(item);
			node.setAttribute("data-key", key);
		}
		update(node, item);
		keep.push(node);
		delete existing[key];
	});
	Object.keys(existing).forEach(function (key) {
		container.removeChild(existing[key]);
	});
	keep.forEach(function (node, i) {
		// 並び順を API の順にそろえる。合っているものは動かさない(動かすと、フォーカスと絵の動きが途切れる)
		if (container.children[i] !== node) {
			container.insertBefore(node, container.children[i] || null);
		}
	});
}

// ---------------------------------------------------------------- 家電カード

/**
 * 家電の表示上の状態(3.3・8.1・8.3)。
 * @returns {{mode: string, label: string, offline: boolean}} mode は power(暖色)/ idle(灰色)
 */
export function statusOf(device) {
	var s = device.state || {};
	if (!device.online) {
		return { mode: "idle", label: "オフライン", offline: true };
	}
	switch (device.type) {
		case "light":
		case "aircon":
			return s.power ? { mode: "power", label: "ON", offline: false } : { mode: "idle", label: "OFF", offline: false };
		case "curtain": {
			var open = s.position > 0;
			var label = s.moving ? "動作中" : open ? "開" : "閉";
			return { mode: open ? "power" : "idle", label: label, offline: false };
		}
		default:
			return { mode: "idle", label: "待機中", offline: false };
	}
}

/** 目盛りの両端の数字と本数。照明・カーテンは 5% ごと、エアコンは 0.5℃ ごと(設定温度の刻み。3.4) */
var SCALES = {
	light: { min: 0, max: 100, ticks: 21, major: 5 },
	aircon: { min: TEMP_MIN, max: TEMP_MAX, ticks: (TEMP_MAX - TEMP_MIN) * 2 + 1, major: 4 },
	curtain: { min: 0, max: 100, ticks: 21, major: 5 },
};

/** 選んでいるカードにだけ出す目盛り(css) */
function createScale(doc, type) {
	var range = SCALES[type];
	var ticks = el(doc, "span", "scale__ticks");
	for (var i = 0; i < range.ticks; i++) {
		ticks.appendChild(el(doc, "span", i % range.major === 0 ? "is-major" : null));
	}
	var scale = append(el(doc, "span", "scale"), [el(doc, "span", null, range.min), ticks, el(doc, "span", null, range.max)]);
	scale.setAttribute("aria-hidden", "true");
	return scale;
}

/** 家電カードを作る。絵が作り直されて動きが途切れないよう、枠は一度だけ作り、値は updateCard で入れる */
function createCard(doc, type) {
	var card = doc.createElement("button");
	card.type = "button";
	card.className = "card hue-" + type;
	card.setAttribute("data-type", type);
	return append(card, [
		createArt(doc, type, "card__art"),
		SCALES[type] ? createScale(doc, type) : null,
		append(el(doc, "span", "card__body"), [
			el(doc, "span", "card__room"),
			el(doc, "span", "card__name"),
			append(el(doc, "span", "card__value"), [el(doc, "span", "card__number"), el(doc, "span", "card__unit")]),
			append(el(doc, "span", "card__note"), [el(doc, "span", "card__label"), el(doc, "span", "card__text")]),
		]),
	]);
}

/** 読み上げ用の説明(aria-label の後半) */
function detailText(device) {
	var s = device.state || {};
	switch (device.type) {
		case "light":
			return "明るさ" + s.brightness + "%";
		case "aircon":
			return (AIRCON_MODES[s.mode] || s.mode) + " 設定" + fmt1(s.target_temp) + "度 室温" + fmt1(s.current_temp) + "度";
		case "curtain":
			return "開き具合" + s.position + "%";
		case "doorbell":
			return "最後の呼び出し " + lastRingText(s.last_ring_at);
		default:
			return "";
	}
}

/**
 * 家電カードの中身を、家電の今の状態に合わせて書き換える。要素そのものは入れ替えない。
 * @param {HTMLElement} card
 * @param {object} device API-02・03 の家電
 * @param {string} roomName 部屋の名前
 */
export function updateCard(card, device, roomName) {
	var st = statusOf(device);
	var view = viewOf(device);
	function text(selector, value) {
		card.querySelector(selector).textContent = value;
	}

	card.classList.toggle("is-on", st.mode === "power");
	card.classList.toggle("is-offline", st.offline); // オフラインはグレー表示(8.1)
	card.classList.toggle("is-heat", device.type === "aircon" && device.state.mode === "heat");
	card.style.setProperty("--level", String(Math.max(0, Math.min(1, view.level))));

	text(".card__room", roomName);
	text(".card__name", shortName(device, roomName));
	text(".card__number", view.value);
	text(".card__unit", view.unit);
	text(".card__label", view.label);
	text(".card__text", view.note);
	card.querySelector(".card__unit").classList.toggle("is-percent", view.unit === "%");
	var value = card.querySelector(".card__value");
	value.classList.toggle("is-number", view.unit !== "");
	value.classList.toggle("is-long", view.unit === "" && view.value.length > 3);

	var ticks = card.querySelectorAll(".scale__ticks span");
	var now = Math.round(view.level * (ticks.length - 1));
	Array.prototype.forEach.call(ticks, function (tick, i) {
		tick.classList.toggle("is-current", i === now);
	});

	card.setAttribute("data-id", device.id);
	card.setAttribute("data-room", device.room_id);
	card.setAttribute(
		"data-hint",
		device.type === "doorbell" ? device.name + "の履歴を見る" : device.name + "を操作する",
	);
	card.setAttribute("aria-label", [device.name, st.label, detailText(device)].filter(Boolean).join(" "));
}

function allCards(doc) {
	return Array.prototype.slice.call(doc.querySelectorAll("#device-cards .card"));
}

/**
 * 選んでいるカードを決める。横に広げて目盛りを出し、画面全体の色もその家電に合わせる(3.3)。
 * フォーカスがシーンや部屋タブに移っても、最後に選んだカードは広げたままにする。
 */
export function selectCard(doc, card) {
	allCards(doc).forEach(function (c) {
		c.classList.toggle("is-selected", c === card);
	});
	doc.body.setAttribute("data-ambient", card.getAttribute("data-type"));
}

/** 選んでいるカードが隠れた・なくなったときは、表示中の先頭のカードを選ぶ */
function keepSelection(doc) {
	var visible = allCards(doc).filter(function (c) {
		return !c.hidden;
	});
	var selected = visible.some(function (c) {
		return c.classList.contains("is-selected");
	});
	if (!selected && visible.length) {
		selectCard(doc, visible[0]);
	}
}

/**
 * 部屋タブの選択に合わせて、家電カードを出し分ける(4.3「下のカードをその部屋に切替」)。
 * @param {Document} doc
 * @param {string} room 部屋 ID。"all" ならすべて
 */
export function applyRoomFilter(doc, room) {
	Array.prototype.forEach.call(doc.querySelectorAll("#device-cards .card"), function (card) {
		card.hidden = !(room === "all" || card.getAttribute("data-room") === room);
	});
	keepSelection(doc);
}

/** 選択中の部屋 ID(部屋タブの aria-selected から) */
export function selectedRoom(doc) {
	var tab = doc.querySelector('#room-tabs .tab[aria-selected="true"]');
	return tab ? tab.getAttribute("data-room") : "all";
}

function roomNames(rooms) {
	var names = {};
	rooms.forEach(function (r) {
		names[r.id] = r.name;
	});
	return names;
}

/**
 * 家電カードをまとめて描く。すでにあるカードは使い回す。
 * @param {Document} doc
 * @param {object[]} devices API-02 の家電(並び順のまま)
 * @param {object[]} rooms API-01 の部屋
 */
export function renderCards(doc, devices, rooms) {
	var names = roomNames(rooms);
	reconcile(
		doc.getElementById("device-cards"),
		devices,
		function (d) {
			return d.id;
		},
		function (d) {
			return createCard(doc, d.type);
		},
		function (card, d) {
			updateCard(card, d, names[d.room_id] || "");
		},
	);
	applyRoomFilter(doc, selectedRoom(doc));
}

// ---------------------------------------------------------------- 部屋タブ

/**
 * 部屋タブを描く(「すべて」+ 部屋。それぞれの家電の台数。3.3)。選択中の部屋は保つ。
 */
export function renderTabs(doc, rooms, devices) {
	var current = selectedRoom(doc);
	var items = [{ id: "all", name: "すべて" }].concat(rooms);
	if (items.map(function (r) {
		return r.id;
	}).indexOf(current) === -1) {
		current = "all";
	}
	reconcile(
		doc.getElementById("room-tabs"),
		items,
		function (r) {
			return r.id;
		},
		function () {
			var tab = doc.createElement("button");
			tab.type = "button";
			tab.className = "tab";
			tab.setAttribute("role", "tab");
			tab.setAttribute("aria-controls", "device-cards");
			return tab;
		},
		function (tab, r) {
			var count = devices.filter(function (d) {
				return r.id === "all" || d.room_id === r.id;
			}).length;
			while (tab.firstChild) {
				tab.removeChild(tab.firstChild);
			}
			append(tab, [el(doc, "span", null, r.name), el(doc, "span", "tab__count num", count)]);
			tab.setAttribute("data-room", r.id);
			tab.setAttribute("data-hint", r.id === "all" ? "すべての家電を表示する" : r.name + "の家電を表示する");
			tab.setAttribute("aria-selected", String(r.id === current));
		},
	);
}

// ---------------------------------------------------------------- シーン

/**
 * シーン列を描く(3つ + 「すべて」。3.3)。
 * @param {Document} doc
 * @param {object[]} scenes API-05 のシーン(並び順のまま)
 */
export function renderScenes(doc, scenes) {
	var items = scenes.slice(0, SCENES_ON_HOME).concat([{ id: "__all", name: "すべて" }]);
	reconcile(
		doc.getElementById("scenes"),
		items,
		function (s) {
			return s.id;
		},
		function () {
			var button = doc.createElement("button");
			button.type = "button";
			button.className = "scene";
			return button;
		},
		function (button, s) {
			var isAll = s.id === "__all";
			var ui = isAll
				? { icon: "grid", desc: "シーンの一覧", detail: "" }
				: SCENE_UI[s.id] || { icon: "play", desc: "", detail: "" };
			while (button.firstChild) {
				button.removeChild(button.firstChild);
			}
			var text = append(el(doc, "span", "scene__text"), [el(doc, "span", "scene__name", s.name), ui.desc ? el(doc, "span", "scene__desc", ui.desc) : null]);
			append(button, [icon(doc, ui.icon), text, ui.colorKey ? el(doc, "span", "color-key color-key--" + ui.colorKey) : null]);
			if (ui.colorKey) {
				button.lastChild.setAttribute("aria-hidden", "true");
			}
			button.setAttribute("data-scene", isAll ? "" : s.id);
			button.setAttribute("data-hint", isAll ? "シーンの一覧を開く" : "「" + s.name + "」を実行する");
			var colorText = { red: "リモコンの赤ボタンでも実行", blue: "リモコンの青ボタンでも実行" }[ui.colorKey] || "";
			button.setAttribute("aria-label", isAll ? "すべてのシーン" : [s.name, ui.detail, colorText].filter(Boolean).join(" "));
		},
	);
}

// ---------------------------------------------------------------- 天気・時計・稼働中の台数・未読数

/**
 * 天気パネルを描く(7.4・8.1)。weather が null なら「—」と「天気を取得できません」。
 * @param {Document} doc
 * @param {object|null} weather API-09 の値
 */
export function renderWeather(doc, weather) {
	var panel = doc.getElementById("weather");
	var iconWrap = doc.getElementById("w-icon");
	var sub = doc.getElementById("w-sub");
	while (iconWrap.firstChild) {
		iconWrap.removeChild(iconWrap.firstChild);
	}
	if (!weather) {
		iconWrap.appendChild(icon(doc, "cloudy", "weather__icon"));
		doc.getElementById("w-temp").textContent = "—";
		doc.getElementById("w-cond").textContent = "天気を取得できません";
		sub.hidden = true;
		doc.getElementById("w-when").hidden = true;
		doc.body.removeAttribute("data-weather");
		panel.setAttribute("aria-label", "天気を取得できません");
		return;
	}
	iconWrap.appendChild(icon(doc, ICONS[weather.icon] ? weather.icon : "cloudy", "weather__icon"));
	doc.getElementById("w-temp").textContent = Math.round(weather.temperature) + "°";
	doc.getElementById("w-cond").textContent = weather.condition;
	doc.getElementById("w-max").textContent = Math.round(weather.temperature_max) + "°";
	doc.getElementById("w-min").textContent = Math.round(weather.temperature_min) + "°";
	var updated = hhmm(new Date(weather.updated_at));
	doc.getElementById("w-updated").textContent = updated;
	sub.hidden = false;
	doc.getElementById("w-when").hidden = false;
	doc.body.setAttribute("data-weather", weather.icon); // 窓の絵の雨(art.css)
	panel.setAttribute(
		"aria-label",
		"天気 " + weather.condition + " " + Math.round(weather.temperature) + "度 最高" +
			Math.round(weather.temperature_max) + "度 最低" + Math.round(weather.temperature_min) + "度 " + updated + "更新",
	);
}

/** あいさつ(3.3:4〜11時「おはようございます」、11〜18時「こんにちは」、それ以外「こんばんは」) */
export function greetingOf(hour) {
	if (hour >= 4 && hour < 11) {
		return "おはようございます";
	}
	if (hour >= 11 && hour < 18) {
		return "こんにちは";
	}
	return "こんばんは";
}

/** 時計・日付・あいさつを描く */
export function renderClock(doc, now) {
	doc.getElementById("clock").textContent = hhmm(now);
	doc.getElementById("date").textContent = now.getMonth() + 1 + "月" + now.getDate() + "日 " + WEEKDAYS[now.getDay()] + "曜日";
	doc.getElementById("greeting").textContent = greetingOf(now.getHours());
}

/** 「4台中 1台が稼働中」を描く */
export function renderSummary(doc, devices) {
	doc.getElementById("total").textContent = String(devices.length);
	doc.getElementById("active").textContent = String(devices.filter(isActive).length);
}

/** 通知ボタンの未読数バッジを描く。0 件ならバッジを隠す */
export function renderUnread(doc, count) {
	var badge = doc.getElementById("notif-count");
	badge.textContent = count > 99 ? "99+" : String(count);
	badge.hidden = count === 0;
	doc.getElementById("notif-button").setAttribute("aria-label", count > 0 ? "通知 未読" + count + "件" : "通知");
}
