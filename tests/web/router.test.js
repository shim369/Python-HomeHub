import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startRouter } from "../../web/tv/js/router.js";
import { renderHomeFixture } from "./helpers.js";

describe("router", () => {
	let calls;
	let focused;
	let listeners;
	beforeEach(() => {
		renderHomeFixture();
		// document は使い回されるので、テストごとに登録した listener を外す
		listeners = [];
		const add = document.addEventListener.bind(document);
		vi.spyOn(document, "addEventListener").mockImplementation((type, fn) => {
			listeners.push([type, fn]);
			add(type, fn);
		});
		calls = [];
		focused = [];
		const screen = {
			handleAction: (action, repeat) => calls.push([action, repeat]),
			focusElement: (el) => {
				focused.push(el);
				return true;
			},
		};
		startRouter(document, screen);
	});

	afterEach(() => {
		vi.restoreAllMocks();
		listeners.forEach(([type, fn]) => document.removeEventListener(type, fn));
	});

	function key(name, init) {
		const event = new KeyboardEvent("keydown", Object.assign({ key: name, cancelable: true, bubbles: true }, init));
		document.dispatchEvent(event);
		return event;
	}

	it("キーを操作名に変えて画面に渡し、ブラウザの標準動作は止める", () => {
		const event = key("ArrowDown");
		expect(calls).toEqual([["down", false]]);
		expect(event.defaultPrevented).toBe(true);
	});

	it("押し続けたことを画面に伝える", () => {
		key("ArrowRight", { repeat: true });
		expect(calls).toEqual([["right", true]]);
	});

	it("割り当てのないキーは渡さず、標準動作も止めない", () => {
		const event = key("a");
		expect(calls).toEqual([]);
		expect(event.defaultPrevented).toBe(false);
	});

	it("スペースキーは画面に渡さず、ボタンの標準動作(クリック)も止める", () => {
		const event = key(" ");
		expect(calls).toEqual([]);
		expect(event.defaultPrevented).toBe(true);
	});

	it("ボタンのクリックは、フォーカスを移してから決定として渡す", () => {
		const scene = document.querySelector(".scene");
		scene.click();
		expect(focused).toEqual([scene]);
		expect(calls).toEqual([["enter", false]]);
	});

	it("ボタン以外のクリックは無視する", () => {
		document.querySelector(".clock").click();
		expect(calls).toEqual([]);
	});

	it("ブラウザのフォーカスが移ったら画面のフォーカスも合わせる", () => {
		const tab = document.querySelector(".tab");
		tab.dispatchEvent(new FocusEvent("focusin", { bubbles: true }));
		expect(focused).toEqual([tab]);
	});
});
