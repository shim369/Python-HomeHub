/**
 * サーバの REST API と SSE を呼ぶ部品(設計書 2.3・5章・7.3)。TV 画面とスマホ画面の両方で使う。
 *
 * - エラーは 5.3 の共通形式 {"error": {"code", "message", "details"}} を ApiError にして投げる
 * - 通信そのものに失敗したときは code が "NETWORK_ERROR" の ApiError(8.1「サーバに接続できない」)
 * - SSE(API-12)を使えないブラウザや、サーバに断られている間は、5秒ごとの取り直しに切り替える(7.3)
 */

/** API の場所(5章) */
export var API_BASE = "/api/v1";

/** SSE を使えないときに取り直す間隔(7.3) */
export var POLLING_INTERVAL_MS = 5000;

/** 取り直し何回ごとに SSE をつなぎ直すか(5秒×6=30秒。7.3) */
export var RECONNECT_TICKS = 6;

/** 何も届かないまま、この時間がたった SSE は切れたとみなす(7.3。サーバは15秒ごとに ping を送る) */
export var SILENCE_MS = 40 * 1000;

/** EventSource.CLOSED。ブラウザが自動の再接続をやめた状態 */
var ES_CLOSED = 2;

/** SSE のイベントの種類(5.2) */
export var EVENT_TYPES = ["device_state", "notification", "scene_done"];

/**
 * API のエラー。code は 5.3 の値か、通信できなかったときの "NETWORK_ERROR"。
 * @param {number} status HTTP ステータス(通信できなかったときは 0)
 * @param {string} code
 * @param {string} message
 * @param {object} [details]
 */
export class ApiError extends Error {
	constructor(status, code, message, details) {
		super(message);
		this.name = "ApiError";
		this.status = status;
		this.code = code;
		this.details = details || {};
	}
}

/**
 * API の呼び出し口を作る。
 * @param {object} [options]
 * @param {function} [options.fetch] fetch の代わり(テスト用)
 * @param {function} [options.EventSource] EventSource の代わり(テスト用)。null なら SSE を使わない
 * @param {object} [options.timers] setInterval・clearInterval の代わり(テスト用)
 * @param {function(): number} [options.now] 今の時刻(ミリ秒。テスト用)
 * @param {string} [options.base] API の場所
 * @param {function(): (string|null)} [options.getToken] ペアリングのトークン(スマホ。5.4)
 * @param {function(ApiError)} [options.onUnauthorized] 401 が返ったとき(接続が解除された。8.1)
 */
export function createApi(options) {
	var opts = options || {};
	var fetchFn = opts.fetch || window.fetch.bind(window);
	var EventSourceClass = "EventSource" in opts ? opts.EventSource : window.EventSource;
	var timers = opts.timers || window;
	var now = opts.now || Date.now;
	var base = opts.base || API_BASE;

	function token() {
		return opts.getToken ? opts.getToken() : null;
	}

	/** API を呼び、成功なら JSON を返す。失敗なら ApiError を投げる */
	async function request(method, path, body) {
		var init = { method: method, headers: { Accept: "application/json" } };
		var t = token();
		if (t) {
			init.headers.Authorization = "Bearer " + t; // 5.4
		}
		if (body !== undefined) {
			init.headers["Content-Type"] = "application/json";
			init.body = JSON.stringify(body);
		}
		var res;
		try {
			res = await fetchFn(base + path, init);
		} catch (e) {
			throw new ApiError(0, "NETWORK_ERROR", "cannot connect to server");
		}
		var data = null;
		try {
			data = await res.json();
		} catch (e) {
			data = null;
		}
		if (!res.ok) {
			var err = data && data.error ? data.error : {};
			var error = new ApiError(res.status, err.code || "INTERNAL_ERROR", err.message || "request failed", err.details);
			if (res.status === 401 && opts.onUnauthorized) {
				opts.onUnauthorized(error);
			}
			throw error;
		}
		return data;
	}

	/**
	 * 状態変化・通知の受け取りを始める(API-12)。
	 * @param {object} handlers
	 * @param {function(object)} [handlers.device_state] 家電の状態が変わった(変わった項目だけ)
	 * @param {function(object)} [handlers.notification] 通知が届いた
	 * @param {function(object)} [handlers.scene_done] シーンの実行が終わった
	 * @param {function()} [handlers.resync] 全家電を取り直すべきとき(再接続した・SSE を使えない)
	 * @param {function()} [handlers.open] つながった(再接続を含む)
	 * @param {function()} [handlers.error] 接続が切れた(自動で再接続する)
	 * @returns {{close: function()}}
	 */
	function openEvents(handlers) {
		var source = null;
		var pollTimer = null;
		var watchTimer = null;
		var lastSeen = 0; // 最後に何かが届いた時刻
		var ticks = 0;
		var disconnected = false;

		function resync() {
			if (handlers.resync) {
				handlers.resync();
			}
		}

		function stopPolling() {
			if (pollTimer !== null) {
				timers.clearInterval(pollTimer);
				pollTimer = null;
			}
		}

		/** SSE を使えない間は、5秒ごとに API-02 で取り直す。SSE のあるブラウザなら、30秒ごとにつなぎ直す(7.3) */
		function startPolling() {
			if (pollTimer !== null) {
				return;
			}
			ticks = 0;
			pollTimer = timers.setInterval(function () {
				ticks += 1;
				resync();
				if (EventSourceClass && ticks % RECONNECT_TICKS === 0) {
					connect();
				}
			}, POLLING_INTERVAL_MS);
		}

		/**
		 * 何も届かない状態が続いたら、つなぎ直す。Wi-Fi が急に切れたときなど、ブラウザが切断に
		 * 気づかないことがあるため(7.3)
		 */
		function watch() {
			if (source.readyState === ES_CLOSED || now() - lastSeen < SILENCE_MS) {
				return;
			}
			disconnected = true;
			startPolling();
			connect();
			if (handlers.error) {
				handlers.error();
			}
		}

		function seen() {
			lastSeen = now();
		}

		function connect() {
			if (source) {
				source.close(); // 前の接続を残さない
			}
			seen();
			// SSE はヘッダーを付けられないので、トークンはクエリで渡す(5.4)
			var t = token();
			var es = new EventSourceClass(base + "/events" + (t ? "?token=" + encodeURIComponent(t) : ""));
			source = es;
			EVENT_TYPES.forEach(function (type) {
				es.addEventListener(type, function (event) {
					seen();
					if (handlers[type]) {
						handlers[type](JSON.parse(event.data));
					}
				});
			});
			es.addEventListener("ping", seen);
			es.addEventListener("open", function () {
				seen();
				stopPolling();
				// 切れたあとの再接続では、その間の変化を取りこぼしているので取り直す(7.3)
				if (disconnected) {
					resync();
				}
				disconnected = false;
				if (handlers.open) {
					handlers.open();
				}
			});
			es.addEventListener("error", function () {
				disconnected = true;
				// サーバに断られた(429・502 など)とき、ブラウザはつなぎ直すのをやめる。代わりにこちらでつなぎ直す
				if (es.readyState === ES_CLOSED) {
					startPolling();
				}
				if (handlers.error) {
					handlers.error();
				}
			});
		}

		if (EventSourceClass) {
			connect();
			watchTimer = timers.setInterval(watch, POLLING_INTERVAL_MS);
		} else {
			startPolling();
		}
		return {
			close: function () {
				stopPolling();
				if (watchTimer !== null) {
					timers.clearInterval(watchTimer);
				}
				if (source) {
					source.close();
				}
			},
		};
	}

	return {
		/** API-01 部屋の一覧 */
		getRooms: function () {
			return request("GET", "/rooms");
		},
		/** API-02 家電の一覧と現在の状態 */
		getDevices: function () {
			return request("GET", "/devices");
		},
		/** API-03 家電1台の詳細 */
		getDevice: function (deviceId) {
			return request("GET", "/devices/" + encodeURIComponent(deviceId));
		},
		/** API-04 家電の状態を変更(変える項目だけ送る) */
		updateDeviceState: function (deviceId, changes) {
			return request("PATCH", "/devices/" + encodeURIComponent(deviceId) + "/state", changes);
		},
		/** API-05 シーンの一覧 */
		getScenes: function () {
			return request("GET", "/scenes");
		},
		/** API-06 シーンを実行 */
		runScene: function (sceneId) {
			return request("POST", "/scenes/" + encodeURIComponent(sceneId) + "/run");
		},
		/** API-07 通知の一覧。unread が true なら未読だけ */
		getNotifications: function (unread) {
			return request("GET", "/notifications" + (unread ? "?unread=true" : ""));
		},
		/** API-08 通知を既読にする */
		markNotificationRead: function (notificationId) {
			return request("PATCH", "/notifications/" + encodeURIComponent(notificationId), { read: true });
		},
		/** API-09 現在の天気 */
		getWeather: function () {
			return request("GET", "/weather");
		},
		/** API-11 表示設定 */
		getSettings: function () {
			return request("GET", "/settings");
		},
		/** API-11 表示設定の変更 */
		putSettings: function (settings) {
			return request("PUT", "/settings", settings);
		},
		/** API-13 死活監視 */
		health: function () {
			return request("GET", "/health");
		},
		/** API-15 ペアリング用 PIN の発行(PC 自身からのみ) */
		issuePin: function () {
			return request("POST", "/pairing/pin");
		},
		/** API-16 PIN を確認してトークンを受け取る */
		pair: function (pin, name) {
			return request("POST", "/pairing", { pin: pin, name: name || null });
		},
		/** API-25 動作モードと、この端末の接続状態 */
		getSession: function () {
			return request("GET", "/auth/session");
		},
		/** API-19 合言葉でログイン */
		login: function (passphrase) {
			return request("POST", "/auth/login", { passphrase: passphrase });
		},
		/** API-20 この端末の接続を解除 */
		logout: function () {
			return request("POST", "/auth/logout");
		},
		/** API-21 承認してもらうためのコードの発行。kind は "tv" か "phone" */
		startDeviceAuth: function (kind) {
			return request("POST", "/device-auth", { kind: kind });
		},
		/** API-22 承認されたかの確認 */
		pollDeviceAuth: function (deviceCode) {
			return request("POST", "/device-auth/token", { device_code: deviceCode });
		},
		/** API-23 コードを出している端末の確認(持ち主だけ) */
		lookupDeviceAuth: function (userCode) {
			return request("POST", "/device-auth/lookup", { user_code: userCode });
		},
		/** API-24 端末の承認・拒否(持ち主だけ) */
		decideDeviceAuth: function (decision) {
			return request("POST", "/device-auth/approve", decision);
		},
		/** API-17 接続中の端末の一覧 */
		getPairedClients: function () {
			return request("GET", "/pairing/clients");
		},
		/** API-18 端末の接続を解除 */
		revokePairedClient: function (clientId) {
			return request("DELETE", "/pairing/clients/" + encodeURIComponent(clientId));
		},
		openEvents: openEvents,
	};
}
