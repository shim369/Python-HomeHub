/**
 * リモコンのキー割当(設計書 4.1)。
 *
 * KeyboardEvent.key の値を、画面で使う共通の操作名に変える。
 * TV メーカーごとのキーの違いは、このファイルの KEY_TO_ACTION だけで吸収する。
 * どこへフォーカスを動かすかは、ここでは決めない(focus.js の役割)。
 */

/** 画面で使う操作名 */
export var ACTIONS = {
  UP: "up",
  DOWN: "down",
  LEFT: "left",
  RIGHT: "right",
  ENTER: "enter", // 決定
  BACK: "back", // 戻る
  RED: "red", // シーン「おやすみ」
  BLUE: "blue", // シーン「外出」
  GREEN: "green", // ホームへ戻る
  YELLOW: "yellow", // 設定画面を開く
};

/** KeyboardEvent.key → 操作名。開発中のキーボードと TV 実機のキーの両方を書く */
var KEY_TO_ACTION = {
  ArrowUp: ACTIONS.UP,
  ArrowDown: ACTIONS.DOWN,
  ArrowLeft: ACTIONS.LEFT,
  ArrowRight: ACTIONS.RIGHT,
  Enter: ACTIONS.ENTER,
  Backspace: ACTIONS.BACK,
  Escape: ACTIONS.BACK,
  GoBack: ACTIONS.BACK, // TV 実機
  ColorF0Red: ACTIONS.RED, // TV 実機
  r: ACTIONS.RED, // 開発時は R キー
  R: ACTIONS.RED,
  ColorF2Blue: ACTIONS.BLUE,
  b: ACTIONS.BLUE,
  B: ACTIONS.BLUE,
  ColorF1Green: ACTIONS.GREEN,
  g: ACTIONS.GREEN,
  G: ACTIONS.GREEN,
  ColorF3Yellow: ACTIONS.YELLOW,
  y: ACTIONS.YELLOW,
  Y: ACTIONS.YELLOW,
};

/**
 * キーの値を操作名に変える。割り当てのないキーは null を返す。
 * @param {string} key KeyboardEvent.key の値
 * @returns {string|null}
 */
export function toAction(key) {
  return Object.prototype.hasOwnProperty.call(KEY_TO_ACTION, key) ? KEY_TO_ACTION[key] : null;
}
