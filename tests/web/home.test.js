import { beforeEach, describe, expect, it } from "vitest";
import { FOCUS_CLASS } from "../../web/tv/js/focus.js";
import { createHomeScreen } from "../../web/tv/js/screens/home.js";
import { focusedName, press, renderHomeFixture, startHome, visibleCards } from "./helpers.js";

// 「すべて」のときの家電カードの並び(3列):
//   照明   エアコン  カーテン
//   ドアホン [   PC(2列分)   ]
const LIGHT = "リビングの照明";
const AIRCON = "リビングのエアコン";
const CURTAIN = "寝室のカーテン";
const DOORBELL = "ドアホン";
const PC = "書斎のPC";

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
	it("家電カードの左上に、1つだけフォーカスが当たる", () => {
		expect(focusedName(home)).toBe(LIGHT);
		expect(document.querySelectorAll("." + FOCUS_CLASS)).toHaveLength(1);
	});

	it("操作ガイドに「OK ○○」が出る", () => {
		expect(document.querySelector(".hint__action").textContent).toBe("リビングの照明を操作する");
	});
});

describe("4.3 家電カード", () => {
	it("→・↓ で家電カードの中を動く", () => {
		press(home, "right");
		expect(focusedName(home)).toBe(AIRCON);
		press(home, "right", "down");
		expect(focusedName(home)).toBe(PC);
		press(home, "left");
		expect(focusedName(home)).toBe(DOORBELL);
	});

	it("PC は2列分:エアコン・カーテンのどちらからも↓で入れ、PC から↑は2列目のエアコン", () => {
		goToCard(AIRCON);
		press(home, "down");
		expect(focusedName(home)).toBe(PC);
		press(home, "up");
		expect(focusedName(home)).toBe(AIRCON);
		goToCard(CURTAIN);
		press(home, "down");
		expect(focusedName(home)).toBe(PC);
	});

	it("1行目の↑は部屋タブ(選択中の部屋)", () => {
		press(home, "up");
		expect(focusedName(home)).toBe("すべて");
	});

	it("1列目の←はシーンの右の列の上(外出)", () => {
		press(home, "left");
		expect(focusedName(home)).toBe("外出");
	});

	it("最終行の↓・3列目の→・PC の→は動かない", () => {
		goToCard(DOORBELL);
		press(home, "down");
		expect(focusedName(home)).toBe(DOORBELL);
		goToCard(CURTAIN);
		press(home, "right");
		expect(focusedName(home)).toBe(CURTAIN);
		goToCard(PC);
		press(home, "right", "down");
		expect(focusedName(home)).toBe(PC);
	});
});

describe("4.3 部屋タブ", () => {
	beforeEach(() => press(home, "up"));

	it("↑は動かない。←は左端で動かない。→でグループ内を動く", () => {
		press(home, "up", "left");
		expect(focusedName(home)).toBe("すべて");
		press(home, "right");
		expect(focusedName(home)).toBe("リビング");
	});

	it("右端の→は通知ボタン", () => {
		press(home, "right", "right", "right", "right");
		expect(focusedName(home)).toBe("通知");
	});

	it("↓は、最後に選んでいた家電カード(まだなければ左上)", () => {
		press(home, "down");
		expect(focusedName(home)).toBe(LIGHT);
		goToCard(PC);
		press(home, "up", "down");
		expect(focusedName(home)).toBe(PC);
	});

	it("決定で下のカードをその部屋に切り替える。フォーカスは動かない", () => {
		press(home, "right", "enter");
		expect(visibleCards()).toEqual([LIGHT, AIRCON, DOORBELL]);
		expect(focusedName(home)).toBe("リビング");
		expect(document.querySelectorAll('.tab[aria-selected="true"]')).toHaveLength(1);
		press(home, "right", "enter");
		expect(visibleCards()).toEqual([CURTAIN]);
		press(home, "right", "enter");
		expect(visibleCards()).toEqual([PC]);
		press(home, "left", "left", "left", "enter");
		expect(visibleCards()).toHaveLength(5);
	});

	it("切り替えで隠れたカードの記憶は使わず、見えている先頭のカードに入る", () => {
		press(home, "right", "right", "right", "enter", "down");
		expect(focusedName(home)).toBe(PC);
	});

	it("カードから↑で戻ると、選択中の部屋のタブに入る", () => {
		press(home, "right", "enter", "down", "up");
		expect(focusedName(home)).toBe("リビング");
	});

	it("決定した部屋で、カードの↑も選択中の部屋に戻る(カードが少なくても)", () => {
		press(home, "right", "right", "right", "enter", "down");
		press(home, "up");
		expect(focusedName(home)).toBe("書斎");
	});
});

describe("4.3 通知・設定ボタン", () => {
	beforeEach(() => press(home, "up", "right", "right", "right", "right"));

	it("右端でない→はグループ内、右端の→と↑は動かない", () => {
		expect(focusedName(home)).toBe("通知");
		press(home, "right");
		expect(focusedName(home)).toBe("設定");
		press(home, "right", "up");
		expect(focusedName(home)).toBe("設定");
	});

	it("↓は家電カード", () => {
		press(home, "down");
		expect(focusedName(home)).toBe(LIGHT);
	});

	it("←は左端なら部屋タブ。初めては右端の書斎(Q-UI-01)、入ったことがあればその部屋タブ", () => {
		home = startHome();
		home.focusElement(document.querySelector(".icon-btn"));
		press(home, "left");
		expect(focusedName(home)).toBe("書斎");
		home.focusElement(document.querySelectorAll(".tab")[1]);
		home.focusElement(document.querySelector(".icon-btn"));
		press(home, "left");
		expect(focusedName(home)).toBe("リビング");
	});
});

describe("4.3 シーン(2列×2行)", () => {
	beforeEach(() => press(home, "left"));

	it("2×2の中を動き、外側の端では動かない", () => {
		expect(focusedName(home)).toBe("外出");
		press(home, "up");
		expect(focusedName(home)).toBe("外出");
		press(home, "down");
		expect(focusedName(home)).toBe("すべて");
		press(home, "down");
		expect(focusedName(home)).toBe("すべて");
		press(home, "left");
		expect(focusedName(home)).toBe("映画モード");
		press(home, "left", "down");
		expect(focusedName(home)).toBe("映画モード");
		press(home, "up");
		expect(focusedName(home)).toBe("おやすみ");
		press(home, "up", "left");
		expect(focusedName(home)).toBe("おやすみ");
	});

	it("右の列の→は家電カード(最後に選んでいたカード)", () => {
		press(home, "right");
		expect(focusedName(home)).toBe(LIGHT);
		goToCard(AIRCON);
		press(home, "left", "right");
		expect(focusedName(home)).toBe(AIRCON);
	});

	it("シーンから初めて家電カードへ入るときは、1列目の一番上", () => {
		home = startHome();
		press(home, "left", "left"); // 外出 → 左の列(おやすみ)
		expect(focusedName(home)).toBe("おやすみ");
		press(home, "right", "right"); // 外出 → 家電カード
		expect(focusedName(home)).toBe(LIGHT);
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
		press(home, "left");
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
