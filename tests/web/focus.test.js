import { describe, expect, it } from "vitest";
import { createFocusManager, FOCUS_CLASS, layout, moveInGrid } from "../../web/tv/js/focus.js";

describe("layout / moveInGrid", () => {
	// 3列:[A][B][C] / [D][ E(2列) ]
	const positions = layout([1, 1, 1, 1, 2], 3);
	const A = 0, B = 1, C = 2, D = 3, E = 4;

	it("幅2の要素は2列分を占め、入らなければ次の行へ送る", () => {
		expect(positions[E]).toEqual({ row: 1, col: 1, span: 2 });
		expect(layout([1, 1, 2], 3)[2]).toEqual({ row: 1, col: 0, span: 2 });
	});

	it("端では動かない(ループしない)", () => {
		expect(moveInGrid(positions, A, "left", 3)).toBe(-1);
		expect(moveInGrid(positions, C, "right", 3)).toBe(-1);
		expect(moveInGrid(positions, A, "up", 3)).toBe(-1);
		expect(moveInGrid(positions, D, "down", 3)).toBe(-1);
		expect(moveInGrid(positions, E, "right", 3)).toBe(-1);
	});

	it("幅2の要素へは、どちらの列からも↓で入れ、↑では左の列の要素に出る", () => {
		expect(moveInGrid(positions, B, "down", 3)).toBe(E);
		expect(moveInGrid(positions, C, "down", 3)).toBe(E);
		expect(moveInGrid(positions, E, "up", 3)).toBe(B);
		expect(moveInGrid(positions, E, "left", 3)).toBe(D);
	});

	it("同じ列に要素がなければ、その行で一番近い左の要素へ(Q-UI-02)", () => {
		const p = layout([1, 1, 1, 1], 3); // 下の行は D だけ
		expect(moveInGrid(p, 2, "down", 3)).toBe(3);
	});
});

describe("createFocusManager", () => {
	function setup() {
		document.body.innerHTML = `
			<div id="a"><button>a0</button><button>a1</button></div>
			<div id="b"><button>b0</button><button>b1</button></div>`;
		const a = Array.from(document.querySelectorAll("#a button"));
		const b = Array.from(document.querySelectorAll("#b button"));
		let time = 0;
		const entered = [];
		const manager = createFocusManager(
			{
				initial: "a",
				groups: {
					a: { items: () => a, columns: "row", edges: { down: "b" }, onEnter: (el) => entered.push(el.textContent) },
					b: { items: () => b, columns: "row", edges: { up: "a" } },
				},
			},
			{ now: () => time },
		);
		return { a, b, manager, entered, setTime: (t) => (time = t) };
	}

	it("開いたとき、必ず1つだけフォーカスが当たる(4.2の1)", () => {
		const { manager } = setup();
		manager.start();
		expect(document.querySelectorAll("." + FOCUS_CLASS)).toHaveLength(1);
		expect(manager.current().group).toBe("a");
	});

	it("別のグループから戻ると、最後に選んでいた要素に戻る(4.2の4)", () => {
		const { a, b, manager } = setup();
		manager.start();
		manager.handleAction("right");
		manager.handleAction("down");
		expect(manager.current().element).toBe(b[0]);
		manager.handleAction("up");
		expect(manager.current().element).toBe(a[1]);
	});

	it("移動先がなければ動かない(4.2の3)", () => {
		const { a, manager } = setup();
		manager.start();
		expect(manager.handleAction("up")).toBe(false);
		expect(manager.current().element).toBe(a[0]);
	});

	it("決定は、そのグループの onEnter を呼ぶ", () => {
		const { manager, entered } = setup();
		manager.start();
		manager.handleAction("enter");
		expect(entered).toEqual(["a0"]);
	});

	it("押し続けたときは150ms間隔に間引く(4.2の7)。1回ずつ押したときは間引かない", () => {
		const { manager, setTime } = setup();
		manager.start();
		setTime(1000);
		expect(manager.handleAction("right", true)).toBe(true);
		setTime(1100);
		expect(manager.handleAction("left", true)).toBe(false);
		expect(manager.handleAction("left", false)).toBe(true);
		setTime(1250);
		expect(manager.handleAction("right", true)).toBe(true);
	});

	it("focusElement でマウスで押した要素にフォーカスを移せる。グループ外の要素は無視する", () => {
		const { b, manager } = setup();
		manager.start();
		expect(manager.focusElement(b[1])).toBe(true);
		expect(manager.current().element).toBe(b[1]);
		expect(manager.focusElement(document.body)).toBe(false);
	});
});
