import { describe, expect, it } from "vitest";
import { createStore } from "../../web/shared/js/store.js";
import { devices } from "./fixtures.js";

describe("store", () => {
	it("SSE の device_state は、届いた項目だけを上書きする(#17)", () => {
		const store = createStore();
		store.setDevices(devices());
		const seen = [];
		store.subscribe((change, payload) => seen.push([change, payload.id]));
		expect(store.applyDeviceState({ id: "ac-living", state: { target_temp: 25.5 }, updated_at: "T2" })).toBe(true);
		expect(store.findDevice("ac-living").state).toEqual({ power: false, mode: "cool", target_temp: 25.5, current_temp: 27.5 });
		expect(store.findDevice("ac-living").updated_at).toBe("T2");
		expect(seen).toEqual([["device", "ac-living"]]);
	});

	it("知らない家電の device_state は無視する", () => {
		const store = createStore();
		store.setDevices(devices());
		expect(store.applyDeviceState({ id: "nope", state: { power: true } })).toBe(false);
		expect(store.findDevice("nope")).toBeNull();
	});

	it("未読の通知が届いたら未読数を1増やす。既読なら増やさない", () => {
		const store = createStore();
		store.setUnreadCount(2);
		store.addNotification({ id: 1, read: false });
		store.addNotification({ id: 2, read: true });
		expect(store.get().unreadCount).toBe(3);
	});

	it("天気を取得できなかったときは null で、weatherError が立つ", () => {
		const store = createStore();
		store.setWeather({ temperature: 12 });
		expect(store.get().weatherError).toBe(false);
		store.setWeather(null);
		expect(store.get().weatherError).toBe(true);
	});

	it("購読を外すと知らされなくなる", () => {
		const store = createStore();
		const seen = [];
		const off = store.subscribe((change) => seen.push(change));
		store.setRooms([]);
		off();
		store.setScenes([]);
		expect(seen).toEqual(["rooms"]);
	});

	it("取り直した家電は、変わったものだけを知らせる。顔ぶれが違えば全部を入れ替える(7.3)", () => {
		const store = createStore();
		store.setDevices(devices());
		const log = [];
		store.subscribe((change, payload) => log.push(change === "device" ? payload.id : change));
		store.refreshDevices(devices());
		expect(log).toEqual([]);
		const next = devices();
		next[0].state.power = true;
		next[3].online = false;
		store.refreshDevices(next);
		expect(log).toEqual(["light-living", "doorbell-living"]);
		expect(store.findDevice("light-living").state.power).toBe(true);
		store.refreshDevices(next.slice(1));
		expect(log[2]).toBe("devices");
	});
});
