/**
 * スマホ画面の起動。index.html から読み込む。全体の組み立てはこのファイルだけで行う。
 *
 *   api.js(トークン付きの REST・SSE)── store.js(状態)── devices.js・sheet.js(SC-09 家電とシーン)
 *                                                    └─ pair.js(SC-10 ペアリング)
 *
 * トークンがないか、401(接続が解除された)のときだけ SC-10 を出す。接続できたら SC-09 に移る(3.2)。
 * トークンがなくても API が使えるとき(demo モード・サーバを動かしている PC 自身)は、ペアリングを省く
 * (5.4「demo モードではペアリングを省略」。docs/questions.md Q-DEMO-02)。
 * テストからは各ファイルを直接 import する。このファイルだけが画面を動かし始めるので、テストでは import しない。
 */

import { createApi } from "../../shared/js/api.js";
import { hideLoading } from "../../shared/js/dom.js";
import { createStore } from "../../shared/js/store.js";
import { createDevicesPanel } from "./devices.js";
import { createPairScreen, createTokenStore } from "./pair.js";
import { createBanner, createMessage } from "./ui.js";

var tokens = createTokenStore(window.localStorage);
var store = createStore();
var events = null;

var api = createApi({
	getToken: tokens.get,
	onUnauthorized: function () {
		// 接続が解除された(8.1)。トークンを捨てて SC-10 へ。まだ接続したことがなければ知らせは出さない
		var hadToken = Boolean(tokens.get());
		tokens.clear();
		stop();
		hideLoading(document);
		pairScreen.show(hadToken ? "接続が解除されました。もう一度PINを入力してください" : "");
	},
});

var message = createMessage(document);
var banner = createBanner(document, api, { onRecovered: loadAll });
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

if (tokens.get()) {
	start();
} else {
	// トークンなしで使えるか確かめる。401 なら onUnauthorized が SC-10 を出す
	api.getRooms().then(start, function (err) {
		if (err && err.code === "NETWORK_ERROR") {
			hideLoading(document);
			pairScreen.show();
			banner.check();
		}
	});
}
