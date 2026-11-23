/**
 * TV 画面の起動。index.html から読み込む。
 *
 * テストからは各ファイル(focus.js・screens/home.js など)を直接 import する。
 * このファイルだけが画面を動かし始めるので、テストでは import しない。
 */

import { startRouter } from "./router.js";
import { startScaling } from "./scale.js";
import { createHomeScreen } from "./screens/home.js";

// 画面全体の拡大縮小(1.3)
startScaling(document.querySelector(".stage"));

var home = createHomeScreen(document);
startRouter(document, home);
home.start();
