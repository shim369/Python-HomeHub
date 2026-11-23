// テスト用のデータ。API-01・02・05 のレスポンスと同じ形で、中身は初期データ(app/db/seed_data.py)と同じ
export const ROOMS = [
	{ id: "living", name: "リビング" },
	{ id: "bedroom", name: "寝室" },
	{ id: "study", name: "書斎" },
];

const UPDATED = "2026-11-24T09:00:00+09:00";

export function devices() {
	return [
		{ id: "light-living", name: "リビングの照明", type: "light", room_id: "living", online: true, state: { power: false, brightness: 100 }, updated_at: UPDATED },
		{ id: "ac-living", name: "リビングのエアコン", type: "aircon", room_id: "living", online: true, state: { power: false, mode: "cool", target_temp: 26.0, current_temp: 27.5 }, updated_at: UPDATED },
		{ id: "curtain-bedroom", name: "寝室のカーテン", type: "curtain", room_id: "bedroom", online: true, state: { position: 100, moving: false }, updated_at: UPDATED },
		{ id: "doorbell-living", name: "ドアホン", type: "doorbell", room_id: "living", online: true, state: { last_ring_at: null }, updated_at: UPDATED },
		{
			id: "pc-study",
			name: "書斎のPC",
			type: "pc",
			room_id: "study",
			online: true,
			state: { volume: 40, muted: false, cpu_percent: 12.5, memory_percent: 63.0 },
			capabilities: ["volume", "slide", "app_launch", "sleep"],
			updated_at: UPDATED,
		},
	];
}

export const SCENES = [
	{ id: "good-night", name: "おやすみ", actions: [] },
	{ id: "away", name: "外出", actions: [] },
	{ id: "movie", name: "映画モード", actions: [] },
];

export const WEATHER = {
	condition: "晴れ",
	icon: "sunny",
	weather_code: 0,
	temperature: 12.3,
	temperature_max: 15.4,
	temperature_min: 8.0,
	updated_at: "2026-11-24T09:05:00+09:00",
};
