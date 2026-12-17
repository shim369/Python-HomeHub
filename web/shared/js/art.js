/**
 * 家電のイラスト(設計書 3.3・3.5・8.2)。TV 画面とスマホ画面で同じものを使う。見た目は shared/css/art.css。
 *
 * innerHTML は、このファイルに書いた決まった絵(ART)にだけ使う(SEC-07)。
 * 明るさ・開き具合は、絵を置く要素の --level(0〜1)で変わる。稼働中は is-on を付ける。
 */

var ART = {
	light: '<svg class="lamp" viewBox="0 0 520 560"><path class="lamp__beam" d="M172 148H348L520 560H0Z"/><path class="lamp__cord" d="M260 0V62"/><rect class="lamp__cap" x="250" y="54" width="20" height="18" rx="4"/><ellipse class="lamp__bulb" cx="260" cy="149" rx="40" ry="17"/><path class="lamp__shade" d="M168 148C172 98 210 70 260 70S348 98 352 148Z"/><path class="lamp__shine" d="M190 136C196 108 218 90 244 85"/></svg>',
	aircon: '<svg class="airflow" viewBox="0 0 600 130" preserveAspectRatio="none"><defs><linearGradient id="AIR" x1="0" y1="0" x2="0" y2="130" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient></defs><path class="airflow__sheet" fill="url(#AIR)" d="M48 0H552L590 130H10Z"/><path stroke="url(#AIR)" d="M60 0C60 50 48 70 36 130"/><path stroke="url(#AIR)" d="M108 0C108 50 97 70 87 130"/><path stroke="url(#AIR)" d="M156 0C156 50 146 70 138 130"/><path stroke="url(#AIR)" d="M204 0C204 50 195 70 189 130"/><path stroke="url(#AIR)" d="M252 0C252 50 244 70 240 130"/><path stroke="url(#AIR)" d="M300 0C300 50 293 70 291 130"/><path stroke="url(#AIR)" d="M348 0C348 50 342 70 342 130"/><path stroke="url(#AIR)" d="M396 0C396 50 391 70 393 130"/><path stroke="url(#AIR)" d="M444 0C444 50 440 70 444 130"/><path stroke="url(#AIR)" d="M492 0C492 50 489 70 495 130"/><path stroke="url(#AIR)" d="M540 0C540 50 538 70 546 130"/></svg><span class="ac-unit"><span class="ac-unit__lip"></span><span class="ac-unit__slot"></span><span class="ac-unit__led"></span></span>',
	curtain: '<span class="window"><svg viewBox="0 0 300 170" preserveAspectRatio="xMidYMax slice"><path fill="#a9bfc6" d="M-200 170V120L-60 104 30 124 110 100 190 122 290 98 500 120V170Z"/><path fill="#86a1aa" d="M-200 170V146H70V132H112V146H168V126H206V146H500V170Z"/><path class="window__rain" stroke="#fff" stroke-width="2" stroke-linecap="round" d="M60 20l-5 18M98 66l-5 18M84 128l-5 18M128 30l-5 18M160 92l-5 18M138 148l-5 18M186 16l-5 18M214 60l-5 18M196 128l-5 18M240 104l-5 18M250 26l-5 18M52 96l-5 18M170 44l-5 18M228 158l-5 18M112 108l-5 18"/></svg><span class="window__mullion"></span></span><span class="drape drape--left"></span><span class="drape drape--right"></span><span class="curtain-rail"></span>',
	doorbell: '<svg class="doorphone" viewBox="0 0 128 184"><rect class="doorphone__edge" x="2" y="2" width="124" height="180" rx="20"/><rect class="doorphone__body" x="6" y="5" width="116" height="172" rx="17"/><circle class="doorphone__dark" cx="64" cy="50" r="27"/><circle class="doorphone__iris" cx="64" cy="50" r="13"/><circle fill="#fff" opacity=".85" cx="72" cy="42" r="5"/><path class="doorphone__speaker" d="M48 93h32M48 102h32"/><circle class="doorphone__dark" cx="64" cy="140" r="21"/><circle class="doorphone__lamp" cx="64" cy="140" r="14"/></svg>',
};

var serial = 0;

/**
 * 家電の種類に合うイラストを作る。知らない種類なら空の要素。
 * @param {Document} doc
 * @param {string} type DEVICES.DEVICE_TYPE
 * @param {string} [className] 置き場所ごとのクラス
 */
export function createArt(doc, type, className) {
	var node = doc.createElement("span");
	node.className = "art" + (className ? " " + className : "");
	node.setAttribute("aria-hidden", "true");
	// 風の濃淡(グラデーション)の ID が、ほかのエアコンの絵と重ならないようにする
	serial += 1;
	node.innerHTML = (ART[type] || "").replace(/AIR/g, "air-fade-" + serial);
	return node;
}
