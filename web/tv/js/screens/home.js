/**
 * ホーム画面 SC-01(設計書 3.3・4.3 版1.9・7.3)。
 *
 * - createHomeScreen:フォーカス(4.3 の移動表を写した focusMap)、決定キー、操作ガイド
 * - startHomeData:API から読み込んで描き、SSE で状態を更新し、時計と天気を定期的に更新する
 *
 * 描画そのものは home-render.js。家電カード・シーン・通知・設定の決定で開く画面(SC-02〜06)は、まだない。
 */

import { createFocusManager } from "../focus.js";
import {
	applyRoomFilter,
	renderCards,
	renderPhoneCount,
	renderClock,
	renderScenes,
	renderSummary,
	renderTabs,
	renderUnread,
	renderWeather,
	updateCard,
} from "./home-render.js";

/** 時計を描き直す間隔 */
export var CLOCK_INTERVAL_MS = 10 * 1000;

/** 天気を取り直す間隔(サーバのキャッシュと同じ 10分。7.4) */
export var WEATHER_INTERVAL_MS = 10 * 60 * 1000;

/** 接続中のスマホの台数を取り直す間隔 */
export var PHONES_INTERVAL_MS = 10 * 1000;

/**
 * ホーム画面のフォーカスと操作を作る。
 * @param {Document} doc
 * @param {object} [options]
 * @param {function(): number} [options.now] focus.js に渡す現在時刻(テスト用)
 * @param {function(HTMLElement)} [options.onFocus] フォーカスが移ったとき
 * @param {function(HTMLElement)} [options.onCard] 家電カードの決定(SC-02 を開く)
 * @param {function(string|null)} [options.onScene] シーンの決定。「すべて」なら null(SC-06・SC-03)
 * @param {function()} [options.onNotifications] 通知ボタンの決定(SC-04)
 * @param {function()} [options.onSettings] 設定ボタンの決定(SC-05)
 */
export function createHomeScreen(doc, options) {
	var opts = options || {};
	function call(name, arg) {
		if (opts[name]) {
			opts[name](arg);
		}
	}
	var hint = doc.querySelector(".hint__action");

	function all(selector) {
		return Array.prototype.slice.call(doc.querySelectorAll(selector));
	}

	function tabs() {
		return all("#room-tabs .tab");
	}

	/** 表示中の家電カードだけを並び順で返す */
	function cards() {
		return all("#device-cards .card").filter(function (el) {
			return !el.hidden;
		});
	}

	/** 部屋タブの決定:下の家電カードをその部屋に切り替える(4.3)。フォーカスは動かさない */
	function selectRoom(tab) {
		tabs().forEach(function (t) {
			t.setAttribute("aria-selected", String(t === tab));
		});
		applyRoomFilter(doc, tab.getAttribute("data-room"));
	}

	var focusMap = {
		initial: "cards", // 初期フォーカス:家電カードの左上
		groups: {
			tabs: {
				items: tabs,
				columns: "row",
				edges: { right: "actions", down: "cards" },
				entry: function (fromGroup, items) {
					// 通知・設定ボタンから← で入るときは右端の部屋(docs/questions.md Q-UI-01)
					if (fromGroup === "actions") {
						return items.length - 1;
					}
					// 家電カードから↑で入るときは選択中の部屋(4.3)
					var selected = items.filter(function (t) {
						return t.getAttribute("aria-selected") === "true";
					})[0];
					return selected ? items.indexOf(selected) : 0;
				},
				onEnter: selectRoom,
			},
			actions: {
				items: function () {
					return all(".topbar__actions .icon-btn");
				},
				columns: "row",
				edges: { left: "tabs", down: "cards" },
				// 通知ボタンは通知画面(SC-04)、設定ボタンは設定画面(SC-05)
				onEnter: function (el) {
					call(el.id === "notif-button" ? "onNotifications" : "onSettings");
				},
			},
			cards: {
				items: cards,
				columns: 3,
				// PC のカードは2列分の幅(3.3)。2列目と3列目の両方の位置として扱う(4.3)
				span: function (el) {
					return el.classList.contains("card--wide") ? 2 : 1;
				},
				edges: { up: "tabs", left: "scenes" },
				entry: function () {
					return 0; // 1行目の左端(1列目の一番上)
				},
				// 家電操作画面(SC-02)を開く
				onEnter: function (el) {
					call("onCard", el);
				},
			},
			scenes: {
				items: function () {
					return all("#scenes .scene");
				},
				columns: 2,
				edges: { right: "cards" },
				entry: function (fromGroup) {
					// 家電カードから← で入るときは右の列の上(外出)(4.3)
					return fromGroup === "cards" ? 1 : 0;
				},
				// シーンは確認ダイアログ(SC-06)を出して実行。「すべて」はシーン画面(SC-03)
				onEnter: function (el) {
					call("onScene", el.getAttribute("data-scene") || null);
				},
			},
		},
		// 戻る・カラーボタン(4.1)は router.js が処理する(ホームでは戻るキーで何もしない)
	};

	function showHint(el) {
		if (hint) {
			hint.textContent = el.getAttribute("data-hint") || "";
		}
	}

	var manager = createFocusManager(focusMap, {
		now: opts.now,
		onFocus: function (el) {
			showHint(el);
			if (opts.onFocus) {
				opts.onFocus(el);
			}
		},
	});

	var started = false;
	return {
		root: doc.querySelector(".main"),
		start: manager.start,
		/** 画面を開く(router.js から呼ぶ)。データの読み込み前なら何もしない(startHomeData が start する) */
		open: function () {},
		close: function () {},
		/** 前の画面から戻ったとき、移る前に選んでいた要素に戻す(4.2 の5) */
		resume: function () {
			if (started || manager.current()) {
				manager.refocus();
			}
		},
		markStarted: function () {
			started = true;
		},
		handleAction: manager.handleAction,
		focusElement: manager.focusElement,
		current: manager.current,
		/** 描き直しで操作ガイドの文言が変わったときに出し直す */
		refreshHint: function () {
			var cur = manager.current();
			if (cur) {
				showHint(cur.element);
			}
		},
	};
}

/**
 * ホーム画面のデータを読み込んで描き、以後の更新をつなぐ。
 * @param {Document} doc
 * @param {object} screen createHomeScreen の戻り値
 * @param {object} api web/shared/js/api.js の createApi の戻り値
 * @param {object} store web/shared/js/store.js の createStore の戻り値
 * @param {object} [options]
 * @param {object} [options.timers] setInterval の代わり(テスト用)
 * @param {function(): Date} [options.now] 現在時刻(テスト用)
 * @param {function(Error)} [options.onError] 読み込みに失敗したとき(既定はコンソールに出す。8.4)
 * @param {function(object)} [options.onAlert] alert の通知が届いたとき(SC-07 割り込み通知)
 * @param {function()} [options.onDisconnected] サーバとの接続が切れた・読み込めなかったとき(SC-08)
 * @param {function()} [options.onConnected] SSE がつながった(つながり直した)とき
 * @returns {Promise<{close: function()}>} 読み込みが終わったら解決する
 */
export async function startHomeData(doc, screen, api, store, options) {
	var opts = options || {};
	var timers = opts.timers || window;
	var now = opts.now || function () {
		return new Date();
	};
	var onError = opts.onError || function (e) {
		// 8.4:画面のエラーは開発時のみブラウザのコンソールに出す
		console.error("[SC-01]", e);
	};

	// ストアが変わったら、変わったところだけを描き直す
	store.subscribe(function (change, payload) {
		var s = store.get();
		if (change === "devices" || change === "rooms") {
			renderTabs(doc, s.rooms, s.devices);
			renderCards(doc, s.devices, s.rooms);
			renderPhoneCount(doc, s.phoneCount);
			renderSummary(doc, s.devices);
			screen.refreshHint();
		} else if (change === "device") {
			// ID をセレクタに埋め込まず、属性を比べて探す(ID に記号が入ってもセレクタが壊れないように)
			var card = Array.prototype.filter.call(doc.querySelectorAll("#device-cards .card"), function (c) {
				return c.getAttribute("data-id") === payload.id;
			})[0];
			var room = s.rooms.filter(function (r) {
				return r.id === payload.room_id;
			})[0];
			if (card) {
				updateCard(card, payload, room ? room.name : "");
				renderPhoneCount(doc, s.phoneCount);
			}
			renderSummary(doc, s.devices);
		} else if (change === "scenes") {
			renderScenes(doc, s.scenes);
		} else if (change === "weather") {
			renderWeather(doc, s.weather);
		} else if (change === "unread") {
			renderUnread(doc, s.unreadCount);
		} else if (change === "phones") {
			renderPhoneCount(doc, s.phoneCount);
		}
	});

	// 時計・日付・あいさつ
	renderClock(doc, now());
	var clockTimer = timers.setInterval(function () {
		renderClock(doc, now());
	}, CLOCK_INTERVAL_MS);

	// 天気。取得できなければ「—」(8.1)。ほかの読み込みとは別に行い、遅くても待たない(8.2)
	async function loadWeather() {
		try {
			store.setWeather(await api.getWeather());
		} catch (e) {
			store.setWeather(null);
		}
	}
	loadWeather();
	var weatherTimer = timers.setInterval(loadWeather, WEATHER_INTERVAL_MS);

	// 接続中のスマホの台数(API-17。PC のカード)。ペアリング・解除は設定画面で起きるので、間をおいて取り直す
	async function loadPhones() {
		try {
			store.setPhoneCount((await api.getPairedClients()).length);
		} catch (e) {
			store.setPhoneCount(null); // 取れなければ「—」
		}
	}
	loadPhones();
	var phonesTimer = timers.setInterval(loadPhones, PHONES_INTERVAL_MS);

	// 全家電の取り直し(SSE の再接続後、SSE を使えないときのポーリング。7.3)
	async function reloadDevices() {
		try {
			store.setDevices(await api.getDevices());
		} catch (e) {
			onError(e);
		}
	}

	/** 部屋・家電・シーン・未読数を読み込む。読み込めたら true */
	async function loadAll() {
		try {
			var results = await Promise.all([
				api.getRooms(),
				api.getDevices(),
				api.getScenes(),
				api.getNotifications(true),
			]);
			store.setRooms(results[0]);
			store.setDevices(results[1]);
			store.setScenes(results[2]);
			store.setUnreadCount(results[3].length);
			return true;
		} catch (e) {
			onError(e);
			if (e && e.code === "NETWORK_ERROR" && opts.onDisconnected) {
				opts.onDisconnected(); // 8.1 サーバに接続できない → SC-08
			}
			return false;
		}
	}

	await loadAll();

	// 読み込みのあとで初期フォーカスを当てる(4.2 の1)
	screen.start();
	if (screen.markStarted) {
		screen.markStarted();
	}

	var connDot = doc.getElementById("conn-dot");
	var connText = doc.getElementById("conn-text");
	function showConnection(connected) {
		if (connDot) {
			connDot.classList.toggle("dot--off", !connected);
		}
		if (connText) {
			connText.textContent = connected ? "· サーバに接続中" : "· サーバに再接続しています";
		}
	}

	var events = api.openEvents({
		device_state: function (event) {
			store.applyDeviceState(event);
		},
		notification: function (n) {
			store.addNotification(n);
			// alert は画面に割り込んで出す(6.2 LEVEL_CD・SC-07)
			if (n.level === "alert" && opts.onAlert) {
				opts.onAlert(n);
			}
		},
		resync: reloadDevices,
		open: function () {
			showConnection(true);
			if (opts.onConnected) {
				opts.onConnected();
			}
		},
		error: function () {
			showConnection(false);
			if (opts.onDisconnected) {
				opts.onDisconnected();
			}
		},
	});

	return {
		/** 全部を読み込み直す(SC-08 の再試行のあと)。読み込めたら true */
		reload: async function () {
			var ok = await loadAll();
			loadWeather();
			return ok;
		},
		close: function () {
			events.close();
			timers.clearInterval(clockTimer);
			timers.clearInterval(weatherTimer);
			timers.clearInterval(phonesTimer);
		},
	};
}
