/**
 * 家電とシーンの見た目の決まり(設計書 3.3・3.5・8.2)。TV 画面とスマホ画面で同じものを使う。
 *
 * innerHTML は、このファイルに書いた決まった SVG(ICONS)にだけ使う(SEC-07)
 */

/** アイコン(線で描いた SVG。8.2) */
export var ICONS = {
	light: '<path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5"/><path d="M9 18h6"/><path d="M10 22h4"/>',
	aircon: '<path d="M6 12H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2"/><path d="M6 8h12"/><path d="M18.3 17.7a2.5 2.5 0 0 1-3.16 3.83 2.53 2.53 0 0 1-1.14-2V12"/><path d="M6.6 15.6A2 2 0 1 0 10 17v-5"/>',
	curtain: '<path d="M3 3h18"/><path d="M20 7H8"/><path d="M20 11H8"/><path d="M10 19h10"/><path d="M8 15h12"/><path d="M4 3v14"/><circle cx="4" cy="19" r="2"/>',
	doorbell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
	thermo: '<path d="M14 4v10.54a4 4 0 1 1-4 0V4a2 2 0 0 1 4 0Z"/>',
	moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
	exit: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/>',
	tv: '<rect width="20" height="15" x="2" y="7" rx="2"/><path d="m17 2-5 5-5-5"/>',
	play: '<path d="M7 4l13 8-13 8z"/>',
	grid: '<rect x="3.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="3.5" width="7" height="7" rx="1.5"/><rect x="3.5" y="13.5" width="7" height="7" rx="1.5"/><rect x="13.5" y="13.5" width="7" height="7" rx="1.5"/>',
	sunny: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
	cloudy: '<path d="M17.5 19H9a7 7 0 1 1 6.71-9h1.79a4.5 4.5 0 1 1 0 9Z"/>',
	rainy: '<path d="M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24"/><path d="M16 14v6M8 14v6M12 16v6"/>',
	snowy: '<path d="M4 14.9A7 7 0 1 1 15.71 8h1.79a4.5 4.5 0 0 1 2.5 8.24"/><path d="M8 15h.01M8 19h.01M12 17h.01M12 21h.01M16 15h.01M16 19h.01"/>',
	back: '<path d="M15 18l-6-6 6-6"/>',
	power: '<path d="M12 2v10"/><path d="M18.4 6.6a9 9 0 1 1-12.77.04"/>',
	bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
	alert: '<path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
	info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4M12 8h.01"/>',
	minus: '<path d="M5 12h14"/>',
	plus: '<path d="M12 5v14M5 12h14"/>',
	link: '<path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/>',
	offline: '<path d="M12 20h.01M8.5 16.43a5 5 0 0 1 7 0M2 8.82a15 15 0 0 1 4.17-2.65M10.66 5c4.01-.36 8.14.9 11.34 3.76M16.85 11.25a10 10 0 0 1 2.22 1.68M5 13a10 10 0 0 1 5.24-2.76M2 2l20 20"/>',
};

/** 決まった SVG アイコンを作る(innerHTML は ICONS の中身にだけ使う。SEC-07) */
export function icon(doc, name, className) {
	var wrap = doc.createElement("span");
	wrap.innerHTML =
		'<svg viewBox="0 0 24 24" aria-hidden="true"' +
		(className ? ' class="' + className + '"' : "") +
		">" +
		(ICONS[name] || ICONS.play) +
		"</svg>";
	return wrap.firstChild;
}

/** エアコンのモード(7.1)の表示名 */
export var AIRCON_MODES = { cool: "冷房", heat: "暖房", dry: "除湿", auto: "自動" };

/**
 * シーンごとの見た目(アイコン・短い説明・リモコンのカラーボタン)。API にはない画面の文言なので、
 * シーン ID(初期データ、Issue #7)ごとにここで決める。知らないシーンは play アイコンで説明なし
 */
export var SCENE_UI = {
	"good-night": { icon: "moon", desc: "消灯・閉める", detail: "照明を消してカーテンを閉める", colorKey: "red" },
	away: { icon: "exit", desc: "消灯・空調・閉", detail: "照明とエアコンを止めてカーテンを閉める", colorKey: "blue" },
	movie: { icon: "tv", desc: "暗くして集中", detail: "照明を30%にしてカーテンを閉める" },
};

/**
 * 稼働中か(3.3:照明・エアコンは電源ON、カーテンは開き具合が0%より大きい)。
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
		default:
			return false;
	}
}

/** 「リビングの照明」のように部屋名が付いている家電は、部屋名を別に出すので「照明」だけにする */
export function shortName(device, roomName) {
	var prefix = roomName + "の";
	return roomName && device.name.indexOf(prefix) === 0 && device.name.length > prefix.length ? device.name.slice(prefix.length) : device.name;
}

/** ドアホンの「最後の呼び出し」の文言 */
export function lastRingText(lastRingAt) {
	if (!lastRingAt) {
		return "まだ鳴っていません";
	}
	var d = new Date(lastRingAt);
	var minutes = d.getMinutes();
	return d.getMonth() + 1 + "月" + d.getDate() + "日 " + (d.getHours() < 10 ? "0" : "") + d.getHours() + ":" + (minutes < 10 ? "0" : "") + minutes;
}

/** エアコンの設定温度の範囲(5.2)。目盛りに使う */
export var TEMP_MIN = 16;
export var TEMP_MAX = 30;

/**
 * カードに出す内容(3.3・3.5)。
 * @returns {{value: string, unit: string, note: string, label: string, level: number}}
 *   value は大きく出す値(unit があれば数値)、note は下の説明、label は note の前に付ける見出し(広いときだけ出す)、
 *   level は目盛りと絵に使う割合(0〜1)
 */
export function viewOf(device) {
	var s = device.state || {};
	if (!device.online) {
		return { value: "オフライン", unit: "", note: "接続できません", label: "", level: 0 };
	}
	switch (device.type) {
		case "light":
			return s.power
				? { value: String(s.brightness), unit: "%", note: "明るさ", label: "", level: s.brightness / 100 }
				: { value: "オフ", unit: "", note: "明るさ " + s.brightness + "%", label: "", level: s.brightness / 100 };
		case "aircon": {
			var room = "室温 " + Number(s.current_temp).toFixed(1) + "°";
			return {
				value: s.power ? Number(s.target_temp).toFixed(1) : "オフ",
				unit: s.power ? "°" : "",
				note: s.power ? (AIRCON_MODES[s.mode] || s.mode) + "  " + room : room,
				label: "",
				level: (s.target_temp - TEMP_MIN) / (TEMP_MAX - TEMP_MIN),
			};
		}
		case "curtain": {
			var open = s.position > 0;
			var note = s.moving ? "動作中" : open ? "開き具合" : "閉まっています";
			return { value: open ? String(s.position) : "閉", unit: open ? "%" : "", note: note, label: "", level: s.position / 100 };
		}
		case "doorbell":
			return { value: "待機中", unit: "", note: lastRingText(s.last_ring_at), label: s.last_ring_at ? "最後の呼び出し " : "", level: 0 };
		default:
			return { value: "—", unit: "", note: "", label: "", level: 0 };
	}
}
