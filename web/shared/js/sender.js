/**
 * 家電の操作の送信(API-04。設計書 3.4・3.5・8.1)。TV 画面とスマホ画面の両方で使う。
 *
 * 操作は画面を先に変える(楽観的更新)。続けて操作するものは待ち時間を付けてまとめて送り、
 * 失敗したら送る前の値に戻して onError に知らせる。
 */

/** 続けて操作したとき、まとめて送るまでの待ち時間(3.4「連打は0.5秒まとめて送信」) */
export var SEND_DELAY_MS = 500;

/**
 * @param {object} deps
 * @param {object} deps.api api.js
 * @param {object} deps.store store.js
 * @param {function(object, string)} deps.onError 失敗したとき(エラー、家電名)
 * @param {object} [deps.timers] setTimeout・clearTimeout の代わり(テスト用)
 */
export function createSender(deps) {
	var store = deps.store;
	var timers = deps.timers || window;
	var waiting = {}; // 家電 ID → { changes: まだ送っていない変更, before: 変える前の値, timer }

	/** まだ送っていない変更を送る。なければ何もしない。失敗したときだけ false で終わる */
	function flush(id) {
		var w = waiting[id];
		if (!w) {
			return Promise.resolve(true);
		}
		if (w.timer) {
			timers.clearTimeout(w.timer);
		}
		delete waiting[id];
		return deps.api.updateDeviceState(id, w.changes).then(
			function (res) {
				// 送っている間に続けて操作された項目は、古い値で上書きしない
				var next = waiting[id] ? waiting[id].before : {};
				var state = {};
				Object.keys(res.state || {}).forEach(function (k) {
					if (!(k in next)) {
						state[k] = res.state[k];
					}
				});
				store.applyDeviceState({ id: id, state: state, updated_at: res.updated_at, online: res.online });
				return true;
			},
			function (err) {
				var d = store.findDevice(id);
				store.applyDeviceState({ id: id, state: w.before });
				if (err && err.code === "DEVICE_OFFLINE") {
					store.applyDeviceState({ id: id, state: {}, online: false });
				}
				deps.onError(err, d ? d.name : "");
				return false;
			},
		);
	}

	/**
	 * 変更を画面に先に当てて送る。
	 * @param {string} id 家電 ID
	 * @param {object} changes API-04 で送る項目
	 * @param {number} [delay] まとめて送るまでのミリ秒。省くとすぐ送る
	 * @param {object} [shown] 画面に先に当てる値が changes と違うとき(カーテンは開き具合ではなく「動作中」)
	 */
	function send(id, changes, delay, shown) {
		var d = store.findDevice(id);
		if (!d) {
			return Promise.resolve();
		}
		var w = waiting[id] || (waiting[id] = { changes: {}, before: {}, timer: null });
		var ahead = shown || changes;
		Object.keys(changes).forEach(function (k) {
			w.changes[k] = changes[k];
		});
		Object.keys(ahead).forEach(function (k) {
			if (!(k in w.before)) {
				w.before[k] = d.state[k];
			}
		});
		store.applyDeviceState({ id: id, state: ahead });
		if (!delay) {
			return flush(id);
		}
		if (w.timer) {
			timers.clearTimeout(w.timer);
		}
		w.timer = timers.setTimeout(function () {
			flush(id);
		}, delay);
		return Promise.resolve();
	}

	return { send: send, flush: flush };
}
