/**
 * 画面全体の拡大縮小(設計書 1.3「1920×1080 を基準とし、他の解像度では全体を拡大縮小する」)。
 *
 * 1920×1080 で作った画面を、ブラウザの表示領域に収まる倍率で拡大縮小し、中央に置く。
 * 縦横の比率が 16:9 と違う場合は、上下または左右に余白ができる。
 */

var BASE_WIDTH = 1920;
var BASE_HEIGHT = 1080;

/**
 * 画面を表示領域に合わせる。
 * @param {HTMLElement} stage 1920×1080 で作った画面の要素
 */
function fit(stage) {
  var scale = Math.min(window.innerWidth / BASE_WIDTH, window.innerHeight / BASE_HEIGHT);
  var x = (window.innerWidth - BASE_WIDTH * scale) / 2;
  var y = (window.innerHeight - BASE_HEIGHT * scale) / 2;
  stage.style.transform = "translate(" + x + "px, " + y + "px) scale(" + scale + ")";
}

/**
 * 画面の拡大縮小を始める。ウィンドウの大きさが変わったときも合わせ直す。
 * @param {HTMLElement} stage 1920×1080 で作った画面の要素
 */
export function startScaling(stage) {
  fit(stage);
  window.addEventListener("resize", function () {
    fit(stage);
  });
}
