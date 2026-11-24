/**
 * ホーム画面 SC-01 の描画(設計書 3.3)。
 *
 * API の値(部屋・家電・シーン・天気・未読数)から、カードやタブの要素を作り、書き換える。
 * - 外から来た文字(家電名・部屋名・シーン名)は textContent で入れる。innerHTML は、
 *   このファイルに書いた決まった SVG アイコンにだけ使う(SEC-07)
 * - すでにある要素は作り直さず中身だけを書き換える。フォーカス中の要素が入れ替わらず、
 *   SSE で状態が変わってもフォーカスの位置が動かない(7.3)
 */

import { AIRCON_MODES, append, el, fmt1, hhmm, ICONS, icon } from "../ui.js";

/**
 * シーンごとの見た目(アイコン・短い説明・リモコンのカラーボタン)。API にはない画面の文言なので、
 * シーン ID(初期データ、Issue #7)ごとにここで決める。知らないシーンは play アイコンで説明なし
 */
var SCENE_UI = {
	"good-night": { icon: "moon", desc: "消灯・閉める", detail: "照明を消してカーテンを閉める", colorKey: "red" },
	away: { icon: "exit", desc: "消灯・空調・閉", detail: "照明とエアコンを止めてカーテンを閉める", colorKey: "blue" },
	movie: { icon: "tv", desc: "暗くして集中", detail: "照明を30%にしてカーテンを閉める" },
};

/** シーン列に出すシーンの数(3.3:3つ + 「すべて」) */
export var SCENES_ON_HOME = 3;

/** CPU・メモリのリングの円周(2πr、r=44) */
var RING_CIRCUMFERENCE = 276.5;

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
	keep.forEach(function (node) {
		container.appendChild(node); // 並び順を API の順にそろえる(同じ要素は移動するだけ)
	});
}

/** 要素のクラスを付け直す。フォーカス(is-focused)は残す */
function setClasses(node, classes) {
	var focused = node.classList.contains("is-focused");
	node.className = classes.join(" ");
	if (focused) {
		node.classList.add("is-focused");
	}
}

// ---------------------------------------------------------------- 家電カード

/**
 * 家電の表示上の状態(3.3・8.1・8.3)。
 * @returns {{mode: string, label: string, offline: boolean}} mode は power(暖色)/ net(緑)/ idle(灰色)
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
		case "pc":
			// Mac がネットワークにつながっていなければ灰色で「ネットワーク切断」(操作はできる。#51)
			if (s.network === false) {
				return { mode: "idle", label: "ネットワーク切断", offline: false };
			}
			return { mode: "net", label: "オンライン", offline: false };
		default:
			return { mode: "idle", label: "待機中", offline: false };
	}
}

/**
 * 稼働中か(3.3:照明・エアコンは電源ON、カーテンは開き具合が0%より大きい、PCはオンライン)。
 * オフラインの家電は稼働中に数えない。
 */
export function isActive(device) {
	var s = device.state || {};
	if (!device.online) {
		return false;
	}
	switch (device.type) {
		case "light":
		case "aircon":
			return Boolean(s.power);
		case "curtain":
			return s.position > 0;
		case "pc":
			return true;
		default:
			return false;
	}
}

/** ドアホンの「最後の呼び出し」の文言 */
export function lastRingText(lastRingAt) {
	if (!lastRingAt) {
		return "まだ鳴っていません";
	}
	var d = new Date(lastRingAt);
	return d.getMonth() + 1 + "月" + d.getDate() + "日 " + hhmm(d);
}

/** カードの名前と部屋名(と補足) */
function title(doc, name, sub) {
	return append(el(doc, "span", "card__title"), [el(doc, "span", "card__name", name), el(doc, "span", "card__room", sub)]);
}

/** 「明るさ 100%」のような、ラベルと大きな数値の行 */
function metric(doc, label, value, unit) {
	var valueEl = el(doc, "span", "metric__value num", value);
	if (unit) {
		valueEl.appendChild(el(doc, "span", "metric__unit", unit));
	}
	return append(el(doc, "span", "metric"), [el(doc, "span", "metric__label", label), valueEl]);
}

/** 細いバー。value は 0〜1 */
function bar(doc, value) {
	var fill = el(doc, "span", "bar__fill");
	fill.style.setProperty("--value", String(Math.max(0, Math.min(1, value))));
	return append(el(doc, "span", "bar"), [fill]);
}

/** CPU・メモリのリング */
function ring(doc, label, percent) {
	var chart = el(doc, "span", "ring__chart");
	chart.innerHTML =
		'<svg viewBox="0 0 104 104" aria-hidden="true"><circle class="ring__track" cx="52" cy="52" r="44"/>' +
		'<circle class="ring__value" cx="52" cy="52" r="44"/></svg>';
	var dash = ((RING_CIRCUMFERENCE * Math.max(0, Math.min(100, Number(percent)))) / 100).toFixed(1);
	chart.querySelector(".ring__value").setAttribute("stroke-dasharray", dash + " " + RING_CIRCUMFERENCE);
	var text = el(doc, "span", "ring__text num", Number(percent).toFixed(Number(percent) % 1 === 0 ? 0 : 1));
	text.appendChild(el(doc, "small", null, "%"));
	chart.appendChild(text);
	return append(el(doc, "span", "ring"), [chart, el(doc, "span", "ring__label", label)]);
}

/** 家電の種類ごとのカードの中身。読み上げ用の説明(aria-label の後半)も返す */
function cardBody(doc, device, roomName) {
	var s = device.state || {};
	var body = el(doc, "span", "card__body");
	switch (device.type) {
		case "light":
			append(body, [title(doc, device.name, roomName), metric(doc, "明るさ", s.brightness, "%"), bar(doc, s.brightness / 100)]);
			return { body: body, label: "明るさ" + s.brightness + "%" };
		case "aircon": {
			var mode = AIRCON_MODES[s.mode] || s.mode;
			var stack = append(el(doc, "span", "metric__stack"), [el(doc, "span", "metric__label", "設定温度")]);
			var value = el(doc, "span", "metric__value num", fmt1(s.target_temp));
			value.appendChild(el(doc, "span", "metric__unit", "°"));
			stack.appendChild(value);
			var room = append(el(doc, "span", "aside-chip"), [icon(doc, "thermo"), doc.createTextNode("室温 "), el(doc, "b", "num", fmt1(s.current_temp) + "°")]);
			append(body, [title(doc, device.name, roomName + " · " + mode), append(el(doc, "span", "metric metric--end"), [stack, room])]);
			return { body: body, label: mode + " 設定" + fmt1(s.target_temp) + "度 室温" + fmt1(s.current_temp) + "度" };
		}
		case "curtain":
			append(body, [title(doc, device.name, roomName), metric(doc, "開き具合", s.position, "%"), bar(doc, s.position / 100)]);
			return { body: body, label: "開き具合" + s.position + "%" };
		case "doorbell": {
			var last = lastRingText(s.last_ring_at);
			var stackD = append(el(doc, "span", "metric__stack"), [el(doc, "span", "metric__label", "最後の呼び出し"), el(doc, "span", "doorbell-last", last)]);
			append(body, [title(doc, device.name, roomName), stackD]);
			return { body: body, label: "最後の呼び出し " + last };
		}
		case "pc": {
			var volumeRow = append(el(doc, "span", "pc-meta__row"), [
				icon(doc, s.muted ? "muted" : "volume"),
				doc.createTextNode(s.muted ? "ミュート " : "音量 "),
				el(doc, "b", "num", s.volume),
			]);
			// 接続中のスマホの台数(API-17)は renderPhoneCount で入れる。読み込むまでは「—」
			var phoneRow = append(el(doc, "span", "pc-meta__row"), [icon(doc, "phone"), doc.createTextNode("スマホ接続 "), el(doc, "b", "num pc-phones", "—")]);
			var stats = append(el(doc, "span", "pc-stats"), [
				ring(doc, "CPU", s.cpu_percent),
				ring(doc, "メモリ", s.memory_percent),
				el(doc, "span", "divider"),
				append(el(doc, "span", "pc-meta"), [volumeRow, phoneRow]),
			]);
			append(body, [append(el(doc, "span", "pc-row"), [title(doc, device.name, roomName), stats])]);
			return {
				body: body,
				label: "CPU" + s.cpu_percent + "% メモリ" + s.memory_percent + "% " + (s.muted ? "ミュート" : "音量" + s.volume),
			};
		}
		default:
			append(body, [title(doc, device.name, roomName)]);
			return { body: body, label: "" };
	}
}

/** 家電カードを作る(中身は updateCard で入れる) */
function createCard(doc) {
	var card = doc.createElement("button");
	card.type = "button";
	card.className = "card";
	return card;
}

/**
 * 家電カードの中身を、家電の今の状態に合わせて書き換える。要素そのものは入れ替えない。
 * @param {HTMLElement} card
 * @param {object} device API-02・03 の家電
 * @param {string} roomName 部屋の名前
 */
export function updateCard(card, device, roomName) {
	var doc = card.ownerDocument;
	var st = statusOf(device);
	var classes = ["card", "card--" + st.mode];
	if (device.type === "pc") {
		classes.push("card--wide"); // PC のカードは2列分の幅(3.3)
	}
	if (st.offline) {
		classes.push("is-offline"); // オフラインはグレー表示(8.1)
	}
	setClasses(card, classes);

	var badges = el(doc, "span", "card__badges");
	if (device.type === "pc") {
		badges.appendChild(el(doc, "span", "chip", "実機"));
	}
	var pill = el(doc, "span", "pill");
	if (st.mode === "net") {
		pill.appendChild(el(doc, "span", "dot"));
	}
	pill.appendChild(doc.createTextNode(st.label));
	badges.appendChild(pill);

	var tile = el(doc, "span", "tile");
	tile.appendChild(icon(doc, device.type));
	var content = cardBody(doc, device, roomName);

	while (card.firstChild) {
		card.removeChild(card.firstChild);
	}
	append(card, [append(el(doc, "span", "card__head"), [tile, badges]), content.body]);

	card.setAttribute("data-id", device.id);
	card.setAttribute("data-room", device.room_id);
	card.setAttribute(
		"data-hint",
		device.type === "doorbell" ? device.name + "の履歴を見る" : device.name + "を操作する",
	);
	card.setAttribute("aria-label", [device.name, device.type === "pc" ? "実機" : "", st.label, content.label].filter(Boolean).join(" "));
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
		function () {
			return createCard(doc);
		},
		function (card, d) {
			updateCard(card, d, names[d.room_id] || "");
		},
	);
	applyRoomFilter(doc, selectedRoom(doc));
}

/**
 * PC のカードに、接続中のスマホの台数を入れる(3.3)。
 * @param {Document} doc
 * @param {number|null} count API-17 の件数。読み込めていなければ null(「—」)
 */
export function renderPhoneCount(doc, count) {
	Array.prototype.forEach.call(doc.querySelectorAll("#device-cards .pc-phones"), function (node) {
		node.textContent = count === null || count === undefined ? "—" : String(count);
	});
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

/** 「5台中 2台が稼働中」を描く */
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
