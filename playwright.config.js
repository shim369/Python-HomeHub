// 結合テスト(設計書 9.1:TV 画面 + スマホ画面 + API + DB。PC はシミュレーション)
//
//   npx playwright test            # サーバを起動し、tests/e2e を順に流す
//   npx playwright show-report     # 結果を見る
//
// テストは1つのサーバを使い回すため、1本ずつ順に流し、各テストの前に開発用 API で初期状態に戻す。
import { defineConfig } from "@playwright/test";

export const PORT = 8765;

export default defineConfig({
	testDir: "tests/e2e",
	fullyParallel: false,
	workers: 1,
	retries: 0,
	timeout: 30 * 1000,
	reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
	use: {
		baseURL: `http://127.0.0.1:${PORT}`,
		browserName: "chromium",
		viewport: { width: 1920, height: 1080 },
		trace: "retain-on-failure",
		screenshot: "only-on-failure",
	},
	webServer: {
		command: "sh tests/e2e/server.sh",
		url: `http://127.0.0.1:${PORT}/api/v1/health`,
		reuseExistingServer: false,
		timeout: 60 * 1000,
		env: { E2E_PORT: String(PORT) },
	},
});
