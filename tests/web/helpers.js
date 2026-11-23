// テスト用の道具。web/tv/index.html の骨組みを jsdom に読み込む
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHomeScreen } from "../../web/tv/js/screens/home.js";
import { renderCards, renderScenes, renderTabs } from "../../web/tv/js/screens/home-render.js";
import { devices, ROOMS, SCENES } from "./fixtures.js";

export function loadHomeDom() {
	const html = readFileSync(resolve(process.cwd(), "web/tv/index.html"), "utf8");
	const body = html.match(/<body>([\s\S]*)<\/body>/)[1].replace(/<script[\s\S]*?<\/script>/g, "");
	document.body.innerHTML = body;
}

/** 骨組みを読み込み、初期データと同じ部屋・家電・シーンを描く */
export function renderHomeFixture() {
	loadHomeDom();
	const list = devices();
	renderTabs(document, ROOMS, list);
	renderCards(document, list, ROOMS);
	renderScenes(document, SCENES);
	return list;
}

/** ホーム画面を作って初期フォーカスを当てる。now を進めれば、リピートの間引きに引っかからない */
export function startHome() {
	renderHomeFixture();
	let time = 0;
	const home = createHomeScreen(document, {
		now: () => {
			time += 1000;
			return time;
		},
	});
	home.start();
	return home;
}

/** 操作を順に押す */
export function press(home, ...actions) {
	actions.forEach((action) => home.handleAction(action, false));
}

/** 今フォーカス中の要素を、画面に出ている名前(家電名・部屋・シーン名・ボタン名)で返す */
export function focusedName(home) {
	const el = home.current().element;
	if (el.matches(".icon-btn")) {
		return el.getAttribute("aria-label").split(" ")[0];
	}
	const label = el.querySelector(".card__name, .scene__name, .tab > span:first-child");
	return label.textContent;
}

/** 表示中の家電カードの名前 */
export function visibleCards() {
	return Array.from(document.querySelectorAll("#device-cards .card"))
		.filter((el) => !el.hidden)
		.map((el) => el.querySelector(".card__name").textContent);
}
