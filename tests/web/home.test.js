import { beforeEach, describe, expect, it } from "vitest";
import { FOCUS_CLASS } from "../../web/tv/js/focus.js";
import { createHomeScreen } from "../../web/tv/js/screens/home.js";
import { focusedName, press, renderHomeFixture, startHome, visibleCards } from "./helpers.js";

// 「すべて」のときの家電カードの並びは横一列:照明 エアコン カーテン ドアホン
// 上から 通知・設定 → 部屋タブ → 家電カード → シーン の順に並ぶ
const LIGHT = "照明";
const AIRCON = "エアコン";
const CURTAIN = "カーテン";
const DOORBELL = "ドアホン";

let home;
beforeEach(() => {
	home = startHome();
});

/** 家電カードの指定した要素にフォーカスを置く */
function goToCard(name) {
	home.focusElement(
		Array.from(document.querySelectorAll("#device-cards .card")).find(
			(el) => el.querySelector(".card__name").textContent === name,
		),
	);
}

describe("初期状態(4.2の1・4.3)", () => {
	it("家電カードの左端に、1つだけフォーカスが当たる", () => {
		expect(focusedName(home)).toBe(LIGHT);
		expect(document.querySelectorAll("." + FOCUS_CLASS)).toHaveLength(1);
	});

	it("操作ガイドに「OK ○○」が出る", () => {
		expect(document.querySelector(".hint__action").textContent).toBe("リビングの照明を操作する");
	});
});

describe("4.3 家電カード(横一列)", () => {
	const selected = () => Array.from(document.querySelectorAll("#device-cards .is-selected")).map((c) => c.querySelector(".card__name").textContent);

	it("←→ で動き、両端では動かない", () => {
		press(home, "left");
		expect(focusedName(home)).toBe(LIGHT);
		press(home, "right");
		expect(focusedName(home)).toBe(AIRCON);
		press(home, "right", "right", "right");
		expect(focusedName(home)).toBe(DOORBELL);
	});

	it("選んだカードだけを広げ、画面の色をその家電に合わせる", () => {
		expect(selected()).toEqual([LIGHT]);
		expect(document.body.getAttribute("data-ambient")).toBe("light");
		press(home, "right");
		expect(selected()).toEqual([AIRCON]);
		expect(document.body.getAttribute("data-ambient")).toBe("aircon");
		press(home, "down"); // シーンに移っても広げたまま
		expect(selected()).toEqual([AIRCON]);
	});

	it("↑は部屋タブ(選択中の部屋)、↓はシーンの左端", () => {
		press(home, "up");
		expect(focusedName(home)).toBe("すべて");
		press(home, "down", "down");
		expect(focusedName(home)).toBe("おやすみ");
	});

	it("部屋を切り替えて選んでいたカードが隠れたら、見えている先頭のカードを広げる", () => {
		press(home, "up", "right", "right", "enter");
		expect(selected()).toEqual([CURTAIN]);
	});
});

describe("4.3 部屋タブ", () => {
	beforeEach(() => press(home, "up"));

	it("←→ でグループ内を動き、両端では動かない", () => {
		press(home, "left");
		expect(focusedName(home)).toBe("すべて");
		press(home, "right");
		expect(focusedName(home)).toBe("リビング");
		press(home, "right", "right");
		expect(focusedName(home)).toBe("寝室");
	});

	it("↑は通知ボタン", () => {
		press(home, "up");
		expect(focusedName(home)).toBe("通知");
	});

	it("↓は、最後に選んでいた家電カード(まだなければ左上)", () => {
		press(home, "down");
		expect(focusedName(home)).toBe(LIGHT);
		goToCard(CURTAIN);
		press(home, "up", "down");
		expect(focusedName(home)).toBe(CURTAIN);
	});

	it("決定で下のカードをその部屋に切り替える。フォーカスは動かない", () => {
		press(home, "right", "enter");
		expect(visibleCards()).toEqual([LIGHT, AIRCON, DOORBELL]);
		expect(focusedName(home)).toBe("リビング");
		expect(document.querySelectorAll('.tab[aria-selected="true"]')).toHaveLength(1);
		press(home, "right", "enter");
		expect(visibleCards()).toEqual([CURTAIN]);
		press(home, "left", "left", "enter");
		expect(visibleCards()).toHaveLength(4);
	});

	it("切り替えで隠れたカードの記憶は使わず、見えている先頭のカードに入る", () => {
		press(home, "right", "right", "enter", "down");
		expect(focusedName(home)).toBe(CURTAIN);
	});

	it("カードから↑で戻ると、選択中の部屋のタブに入る", () => {
		press(home, "right", "enter", "down", "up");
		expect(focusedName(home)).toBe("リビング");
	});

	it("決定した部屋で、カードの↑も選択中の部屋に戻る(カードが少なくても)", () => {
		press(home, "right", "right", "enter", "down");
		press(home, "up");
		expect(focusedName(home)).toBe("寝室");
	});
});

describe("4.3 通知・設定ボタン", () => {
	beforeEach(() => press(home, "up", "up"));

	it("←→ でグループ内を動き、端と↑では動かない", () => {
		press(home, "left", "up");
		expect(focusedName(home)).toBe("通知");
		press(home, "right", "right", "up");
		expect(focusedName(home)).toBe("設定");
	});

	it("↓は部屋タブ(最後に選んでいた部屋)", () => {
		press(home, "down");
		expect(focusedName(home)).toBe("すべて");
		press(home, "right", "up", "down");
		expect(focusedName(home)).toBe("リビング");
	});
});

describe("4.3 シーン(横一列)", () => {
	beforeEach(() => press(home, "down"));

	it("←→ で動き、両端と↓では動かない", () => {
		press(home, "left", "down");
		expect(focusedName(home)).toBe("おやすみ");
		press(home, "right");
		expect(focusedName(home)).toBe("外出");
		press(home, "right", "right", "right");
		expect(focusedName(home)).toBe("すべて");
	});

	it("↑は、最後に選んでいた家電カード", () => {
		press(home, "up");
		expect(focusedName(home)).toBe(LIGHT);
		goToCard(CURTAIN);
		press(home, "down", "up");
		expect(focusedName(home)).toBe(CURTAIN);
	});
});

describe("戻る・カラーボタン(ホーム)", () => {
	it("戻るは何もしない", () => {
		press(home, "back");
		expect(focusedName(home)).toBe(LIGHT);
	});
});

describe("その他", () => {
	it("フォーカスが移ると操作ガイドも変わる", () => {
		press(home, "down", "right");
		expect(document.querySelector(".hint__action").textContent).toBe("「外出」を実行する");
	});

	it("操作ガイド・時計・天気はフォーカス移動の対象にならない", () => {
		const hint = document.querySelector(".hintbar");
		expect(home.focusElement(hint)).toBe(false);
		expect(home.focusElement(document.querySelector(".clock"))).toBe(false);
	});

	it("onFocus オプションが呼ばれる", () => {
		renderHomeFixture();
		const seen = [];
		const h = createHomeScreen(document, { onFocus: (el) => seen.push(el) });
		h.start();
		expect(seen).toHaveLength(1);
	});
});
