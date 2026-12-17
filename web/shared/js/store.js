/**
 * 画面の状態(設計書 2.3・7.3)。TV 画面とスマホ画面の両方で使う。
 *
 * API から取った部屋・家電・シーン・天気・未読数を持ち、変わったら購読している画面に知らせる。
 * SSE の device_state は、届いた項目だけを今の状態に上書きする(5.2・Issue #17)。
 */

/**
 * ストアを作る。
 * @returns {object}
 */
export function createStore() {
	var state = {
		rooms: [],
		devices: [],
		scenes: [],
		weather: null,
		weatherError: false,
		unreadCount: 0,
	};
	var listeners = [];

	/** 変わったことを知らせる。change は "devices" / "device" / "rooms" など */
	function notify(change, payload) {
		listeners.slice().forEach(function (fn) {
			fn(change, payload);
		});
	}

	function findDevice(id) {
		for (var i = 0; i < state.devices.length; i++) {
			if (state.devices[i].id === id) {
				return state.devices[i];
			}
		}
		return null;
	}

	var store = {
		/** 今の状態(読み取りのみ。書き換えるときは set〜 を使う) */
		get: function () {
			return state;
		},

		/**
		 * 状態が変わったときに呼ぶ関数を登録する。
		 * @param {function(string, *)} fn
		 * @returns {function()} 登録を外す関数
		 */
		subscribe: function (fn) {
			listeners.push(fn);
			return function () {
				listeners = listeners.filter(function (l) {
					return l !== fn;
				});
			};
		},

		setRooms: function (rooms) {
			state.rooms = rooms;
			notify("rooms", rooms);
		},

		setDevices: function (devices) {
			state.devices = devices;
			notify("devices", devices);
		},

		/**
		 * 取り直した全家電(7.3)を当てる。変わった家電だけを知らせるので、5秒ごとに呼んでも画面は作り直されない。
		 * 家電の顔ぶれが違うときは全部を入れ替える。
		 * @param {object[]} devices API-02 のレスポンス
		 */
		refreshDevices: function (devices) {
			var ids = function (list) {
				return JSON.stringify(list.map(function (d) {
					return [d.id, d.name, d.room_id];
				}));
			};
			if (ids(devices) !== ids(state.devices)) {
				store.setDevices(devices);
				return;
			}
			devices.forEach(function (next) {
				var now = findDevice(next.id);
				var changed = now.online !== next.online || Object.keys(next.state).some(function (k) {
					return now.state[k] !== next.state[k];
				});
				if (changed) {
					store.applyDeviceState(next);
				}
			});
		},

		/**
		 * SSE の device_state を当てる。届いた項目だけを上書きする。
		 * 知らない家電なら何もしない(全家電の取り直しで追いつく)。
		 * @param {{id: string, state: object, updated_at: string}} event
		 * @returns {boolean} 当てたら true
		 */
		applyDeviceState: function (event) {
			var device = findDevice(event.id);
			if (!device) {
				return false;
			}
			var merged = {};
			Object.keys(device.state).forEach(function (k) {
				merged[k] = device.state[k];
			});
			Object.keys(event.state || {}).forEach(function (k) {
				merged[k] = event.state[k];
			});
			device.state = merged;
			// オンライン・オフラインの切り替え(7.2「障害を発生させる」。docs/questions.md Q-UI-04)
			if (typeof event.online === "boolean") {
				device.online = event.online;
			}
			if (event.updated_at) {
				device.updated_at = event.updated_at;
			}
			notify("device", device);
			return true;
		},

		findDevice: findDevice,

		/** シーンを ID で探す。なければ null */
		findScene: function (id) {
			return (
				state.scenes.filter(function (s) {
					return s.id === id;
				})[0] || null
			);
		},

		setScenes: function (scenes) {
			state.scenes = scenes;
			notify("scenes", scenes);
		},

		/** 天気。取得できなかったときは null を渡す(8.1「天気を取得できません」) */
		setWeather: function (weather) {
			state.weather = weather;
			state.weatherError = weather === null;
			notify("weather", weather);
		},

		setUnreadCount: function (count) {
			state.unreadCount = count;
			notify("unread", count);
		},

		/** SSE の notification が届いた。未読なら未読数を1増やす */
		addNotification: function (notification) {
			if (!notification.read) {
				state.unreadCount += 1;
				notify("unread", state.unreadCount);
			}
		},
	};
	return store;
}
