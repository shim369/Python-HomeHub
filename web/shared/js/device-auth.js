/**
 * コードを出して、持ち主の承認を待つ(設計書 5.6。cloud モード)。テレビ(SC-11)とスマホ(SC-12)で使う。
 *
 * コードを受け取ったら5秒ごとに確かめ、承認されたら終わる。期限が切れたら新しいコードに変える。
 * 通信できないときも、つながるまで続ける。
 */

/** 承認されたかを確かめる間隔(秒) */
export var POLL_SEC = 5;

/**
 * @param {object} deps
 * @param {object} deps.api api.js
 * @param {string} deps.kind "tv" か "phone"
 * @param {function(string)} deps.onCode 新しいコードを受け取った
 * @param {function(number)} deps.onRest 残り時間(秒)。1秒ごと
 * @param {function(string)} deps.onNotice 知らせ。"denied"(拒否された)・"offline"(通信できない)・
 *   "no-cookie"(承認されたが、ブラウザが接続を覚えられない)・""(知らせなし)
 * @param {function()} deps.onConnected つながった
 * @param {object} [deps.timers] setInterval・clearInterval の代わり(テスト用)
 * @param {function(): number} [deps.now] 今の時刻(ミリ秒。テスト用)
 */
export function createDeviceAuth(deps) {
	var api = deps.api;
	var timers = deps.timers || window;
	var now = deps.now || Date.now;
	var timer = null;
	var code = null; // { device_code, expiresAt }
	var busy = false;
	var ticks = 0;

	function fail() {
		deps.onNotice("offline");
	}

	function issue() {
		return api.startDeviceAuth(deps.kind).then(function (res) {
			code = { device_code: res.device_code, expiresAt: new Date(res.expires_at).getTime() };
			deps.onCode(res.user_code);
			deps.onRest(rest());
		});
	}

	function rest() {
		return Math.max(0, Math.round((code.expiresAt - now()) / 1000));
	}

	function connected() {
		// Cookie を保存しないブラウザでは、承認されてもつながらない
		return api.getSession().then(function (session) {
			if (session.client) {
				stop();
				deps.onConnected();
			} else {
				stop();
				deps.onNotice("no-cookie");
			}
		});
	}

	function poll() {
		return api.pollDeviceAuth(code.device_code).then(function (res) {
			if (res.status === "approved") {
				return connected();
			}
			if (res.status === "pending") {
				deps.onNotice("");
				return null;
			}
			code = null; // denied・expired。次のコードを取る
			if (res.status === "denied") {
				deps.onNotice("denied");
			}
			return issue();
		});
	}

	function run(step) {
		if (busy) {
			return;
		}
		busy = true;
		step().catch(fail).then(function () {
			busy = false;
		});
	}

	function tick() {
		ticks += 1;
		if (code) {
			deps.onRest(rest());
		}
		if (ticks % POLL_SEC === 0) {
			run(code ? poll : issue);
		}
	}

	function stop() {
		if (timer !== null) {
			timers.clearInterval(timer);
			timer = null;
		}
		code = null;
	}

	return {
		start: function () {
			if (timer === null) {
				ticks = 0;
				timer = timers.setInterval(tick, 1000);
				run(issue);
			}
		},
		stop: stop,
	};
}

/** コードを読みやすく区切る(123456 → 123 456) */
export function formatCode(code) {
	return code.slice(0, 3) + " " + code.slice(3);
}

/** 残り時間の文言 */
export function restText(sec) {
	return "残り " + Math.floor(sec / 60) + ":" + (sec % 60 < 10 ? "0" : "") + (sec % 60);
}

/** onNotice の知らせを文言にする */
export function noticeText(notice) {
	switch (notice) {
		case "denied":
			return "承認されませんでした。新しいコードで、もう一度お試しください";
		case "offline":
			return "サーバに接続できません。自動でやり直しています";
		case "no-cookie":
			return "承認されましたが、このブラウザは接続を保存できません。Cookie を使えるようにしてから、開き直してください";
		default:
			return "";
	}
}
