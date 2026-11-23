/**
 * ホーム画面 SC-01(設計書 3.3・4.3)。
 *
 * focusMap(4.3 の移動表)とフォーカスの処理は、focus.js を作ってからここに書く。
 */

import { startScaling } from "../scale.js";

// 画面全体の拡大縮小(1.3)。全画面で使うため、router.js を作ったらそちらに移す
startScaling(document.querySelector(".stage"));
