/**
 * スマホ画面の起動。index.html から読み込む。全体の組み立てはこのファイルだけで行う。
 *
 *   api.js(トークン付きの REST・SSE)── store.js(状態)── devices.js・sheet.js(SC-09 家電とシーン)
 *                                                    └─ pair.js(SC-10 ペアリング)
 *
 * トークンがないか、401(接続が解除された)のときだけ SC-10 を出す。接続できたら SC-09 に移る(3.2)。
 * トークンがなくても API が使えるとき(demo モード・サーバを動かしている PC 自身)は、ペアリングを省く
 * (5.4「demo モードではペアリングを省略」。docs/questions.md Q-DEMO-02)。
 * cloud モードでは、つないでいなければ login.js(SC-12)、つないだあとは clients.js(SC-13 端末の管理)を使う(5.6)。
 * テストからは各ファイルを直接 import する。このファイルだけが画面を動かし始めるので、テストでは import しない。
 */

import { createApi } from "../../shared/js/api.js";
import { hideLoading } from "../../shared/js/dom.js";
import { createStore } from "../../shared/js/store.js";
import { createDevicesPanel } from "./devices.js";
import { createClientsScreen } from "./clients.js";
import { createLoginScreen } from "./login.js";
import { createPairScreen, createTokenStore } from "./pair.js";
import { createBanner, createMessage } from "./ui.js";

var tokens = createTokenStore(window.localStorage);
var store = createStore();
var events = null;
var cloud = false; // cloud モードか(API-25)
var begun = false; // 動作モードが分かり、始めたか

var api = createApi({
	getToken: tokens.get,
	onUnauthorized: function () {
		// 接続が解除された(8.1)。トークンを捨てて SC-10 へ。まだ接続したことがなければ知らせは出さない
		var hadToken = Boolean(tokens.get());
		tokens.clear();
		stop();
		hideLoading(document);
		if (cloud) {
			// つないでいた端末が、期限切れか解除になった
			clientsScreen.close();
			loginScreen.show("接続が切れました。もう一度つないでください");
			return;
		}
		pairScreen.show(hadToken ? "接続が解除されました。もう一度PINを入力してください" : "");
	},
});

var message = createMessage(document);
var banner = createBanner(document, api, { onRecovered: function () {
	return begun ? loadAll() : boot();
} });
var panel = createDevicesPanel(document, { api: api, store: store, message: message });
var remote = document.getElementById("remote");

var pairScreen = createPairScreen(document, {
	api: api,
	tokens: tokens,
	onPaired: function (res) {
		start();
		message.show("「" + res.name + "」として接続しました");
	},
});

var clientsScreen = createClientsScreen(document, { api: api, message: message, onLogout: function () {
	window.location.reload();
} });

var loginScreen = createLoginScreen(document, { api: api, onConnected: function () {
	api.getSession().then(begin, start);
} });

/** 部屋・家電・シーンを読み込む */
function loadAll() {
	return Promise.all([api.getRooms(), api.getDevices(), api.getScenes()]).then(
		function (res) {
			store.setRooms(res[0]);
			store.setDevices(res[1]);
			store.setScenes(res[2]);
		},
		function (err) {
			if (err && err.code === "NETWORK_ERROR") {
				banner.show();
			} else if (err && err.code !== "UNAUTHORIZED") {
				message.error(err);
			}
		},
	).then(function () {
		hideLoading(document);
	});
}

/** SC-09 を出し、読み込んで SSE で状態を受け取り始める */
function start() {
	pairScreen.hide();
	remote.hidden = false;
	loadAll();
	if (events) {
		events.close();
	}
	events = api.openEvents({
		device_state: function (event) {
			store.applyDeviceState(event);
		},
		resync: function () {
			api.getDevices().then(function (list) {
				store.refreshDevices(list);
			}, function () {});
		},
		open: function () {
			if (banner.isShown()) {
				banner.check();
			}
		},
		error: function () {
			banner.check(); // 本当につながらなければ上部に帯を出す(401 なら SC-10 へ)
		},
	});
}

function stop() {
	if (events) {
		events.close();
		events = null;
	}
	banner.hide();
	panel.closeSheet();
	remote.hidden = true;
}

/** トークンがあれば SC-09 を出す。なければ、トークンなしで使えるか確かめる。401 なら onUnauthorized が SC-10 を出す */
function beginLocal() {
	if (tokens.get()) {
		start();
		return;
	}
	api.getRooms().then(start, function (err) {
		if (err && err.code !== "UNAUTHORIZED") {
			begun = false;
			waitForServer();
		}
	});
}

function begin(session) {
	begun = true;
	cloud = session.mode === "cloud";
	if (!cloud) {
		beginLocal();
	} else if (session.client) {
		clientsScreen.setClient(session.client);
		start();
	} else {
		hideLoading(document);
		loginScreen.show();
	}
}

/** サーバが応えないときは帯を出し、つながったら最初からやり直す */
function waitForServer() {
	hideLoading(document);
	banner.show();
}

function boot() {
	return api.getSession().then(begin, waitForServer);
}

boot();
