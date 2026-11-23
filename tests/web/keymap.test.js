import { describe, expect, it } from "vitest";
import { ACTIONS, toAction } from "../../web/tv/js/keymap.js";

// 設計書 4.1 のキー割当表
describe("keymap", () => {
	it.each([
		["ArrowUp", "up"],
		["ArrowDown", "down"],
		["ArrowLeft", "left"],
		["ArrowRight", "right"],
		["Enter", "enter"],
		["Backspace", "back"],
		["Escape", "back"],
		["GoBack", "back"],
		["ColorF0Red", "red"],
		["r", "red"],
		["ColorF2Blue", "blue"],
		["b", "blue"],
		["ColorF1Green", "green"],
		["g", "green"],
		["ColorF3Yellow", "yellow"],
		["y", "yellow"],
	])("%s は %s", (key, action) => {
		expect(toAction(key)).toBe(action);
	});

	it("割り当てのないキーは null", () => {
		expect(toAction("a")).toBeNull();
		expect(toAction("toString")).toBeNull();
	});

	it("操作名は4.1の動作と1対1", () => {
		expect(Object.values(ACTIONS).sort()).toEqual(
			["back", "blue", "down", "enter", "green", "left", "red", "right", "up", "yellow"],
		);
	});
});
