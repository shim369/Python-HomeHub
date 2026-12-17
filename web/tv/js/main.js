/**
 * TV 画面の起動。index.html から読み込む。全体の組み立てはこのファイルだけで行う。
 *
 *   api.js(REST・SSE)── store.js(状態)── 各画面(screens/*.js)
 *                                              │
 *   keymap.js ── router.js(画面の積み重ね・戻る・カラーボタン)── focus.js(フォーカス)
 *
 * テストからは各ファイルを直接 import する。このファイルだけが画面を動かし始めるので、テストでは import しない。
 */

import { createApi } from "../../shared/js/api.js";
import { hideLoading } from "../../shared/js/dom.js";
import { createStore } from "../../shared/js/store.js";
import { createRouter } from "./router.js";
import { startScaling } from "./scale.js";
import { createConnectScreen } from "./screens/connect.js";
import { createAlert } from "./screens/alert.js";
import { createDeviceScreen } from "./screens/device.js";
import { createDialog } from "./screens/dialog.js";
import { createHomeScreen, startHomeData } from "./screens/home.js";
import { createNotificationsScreen } from "./screens/notifications.js";
import { createOffline } from "./screens/offline.js";
import { createScenesScreen, sceneLines } from "./screens/scenes.js";
import { applySettings, createSettingsScreen } from "./screens/settings.js";
import { showToast, toastError } from "./ui.js";

// 画面全体の拡大縮小(1.3)
startScaling(document.querySelector(".stage"));

var session = null; // 動作モードと、このテレビの接続状態(API-25)
var api = createApi({
	// cloud モードで、つないでおく期限が切れたか解除された。開き直して、接続コード(SC-11)を出す
	onUnauthorized: function () {
		api.getSession().then(function (s) {
			if (s.mode === "cloud" && !s.client) {
				window.location.reload();
			}
		}, function () {});
	},
});
var store = createStore();

// 赤=おやすみ・青=外出は確認してから実行、黄=設定画面(4.1)
var COLOR_SCENES = { red: "good-night", blue: "away" };
var router = createRouter(document, {
	onColorKey: function (action) {
		if (action === "yellow") {
			openSettings();
		} else if (COLOR_SCENES[action]) {
			runScene(COLOR_SCENES[action]);
		}
	},
});

var dialog = createDialog(document, router);
var alertOverlay = createAlert(document, router);
var deviceScreen = createDeviceScreen(document, { api: api, store: store, router: router });
var scenesScreen = createScenesScreen(document, { store: store, runScene: runScene, router: router });
var notificationsScreen = createNotificationsScreen(document, { api: api, store: store, router: router });
var settingsScreen = createSettingsScreen(document, {
	api: api,
	dialog: dialog,
	router: router,
	getClient: function () {
		return session ? session.client : null;
	},
	onLogout: function () {
		window.location.reload();
	},
});

/** シーンを確認ダイアログ(SC-06)で確かめてから実行する(API-06) */
function runScene(sceneId) {
	var scene = store.findScene(sceneId);
	if (!scene) {
		return;
	}
	dialog
		.confirm({ title: "「" + scene.name + "」を実行しますか", lines: sceneLines(scene, store), yesHint: "「" + scene.name + "」を実行する" })
		.then(function (ok) {
			if (!ok) {
				return;
			}
			api.runScene(sceneId).then(
				function () {
					showToast(document, "「" + scene.name + "」を実行しました");
				},
				function (err) {
					// 「device curtain-bedroom is moving」から家電名を出す(8.1「カーテンが動作中です…」)
					var match = /device (\S+)/.exec(err.message || "");
					var device = match ? store.findDevice(match[1]) : null;
					toastError(document, err, device ? device.name : "");
				},
			);
		});
}

/** 家電カードの決定:家電操作画面(SC-02)を開く。オフラインなら再接続を試す(8.1) */
function openDevice(card) {
	var id = card.getAttribute("data-id");
	var device = store.findDevice(id);
	if (!device) {
		return;
	}
	if (device.online) {
		router.push(deviceScreen, { id: id });
		return;
	}
	api.getDevice(id).then(
		function (res) {
			store.applyDeviceState({ id: res.id, state: res.state, updated_at: res.updated_at, online: res.online });
			if (res.online) {
				router.push(deviceScreen, { id: id });
			} else {
				showToast(document, device.name + "に接続できません");
			}
		},
		function (err) {
			toastError(document, err, device.name);
		},
	);
}

function openSettings() {
	if (router.depth() > 1) {
		router.home();
	}
	router.push(settingsScreen);
}

var home = createHomeScreen(document, {
	onCard: openDevice,
	onScene: function (sceneId) {
		if (sceneId) {
			runScene(sceneId);
		} else {
			router.push(scenesScreen); // 「すべて」はシーン画面(SC-03)
		}
	},
	onNotifications: function () {
		router.push(notificationsScreen);
	},
	onSettings: openSettings,
});

var data = null;
var offline = createOffline(document, router, api, {
	onRecovered: function () {
		if (data) {
			data.reload();
		}
	},
});

/** ホーム画面を出して、動かし始める */
function start() {
	router.start(home);
	router.listen();

	// 表示設定(文字サイズ・ハイコントラスト・動きを減らす)を当てる(8.3)
	api.getSettings().then(
		function (settings) {
			applySettings(document, settings);
		},
		function () {},
	);

	// API から読み込んで描き、初期フォーカスを当てる。SSE で状態を受け取る
	startHomeData(document, home, api, store, {
		onAlert: function (notification) {
			alertOverlay.show(notification); // SC-07
		},
		onDisconnected: function () {
			offline.check(); // 本当にサーバに接続できなければ SC-08
		},
		onConnected: function () {
			if (router.isOverlayOpen(offline.screen)) {
				offline.retry(); // つながり直したら SC-08 を閉じて読み込み直す
			}
		},
	}).then(function (handle) {
		data = handle;
		hideLoading(document); // 読み込めなかったときは、接続エラー(SC-08)がこの上に出ている
	});
}

var connect = createConnectScreen(document, {
	api: api,
	url: window.location.origin + "/remote/",
	onConnected: function () {
		api.getSession().then(begin, start);
	},
});

/** cloud モードで、まだつないでいないテレビなら SC-11 を出す。ほかはそのまま始める(5.6) */
function begin(s) {
	session = s;
	if (s.mode === "cloud" && !s.client) {
		hideLoading(document);
		connect.show();
	} else {
		start();
	}
}

// 通信できないときもホームを始める(接続エラー SC-08 が出て、つながったら読み込み直す)
api.getSession().then(begin, start);
