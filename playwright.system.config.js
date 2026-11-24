// システムテスト(設計書 9.1:Oracle 構成での一通りの操作と、8.2 の性能目標)
//
//   docker compose up --build -d                              # demo + Oracle 26ai Free(:8080)
//   npx playwright test -c playwright.system.config.js
//
// 別の場所に向けるときは ST_BASE_URL=http://... を付ける
import { defineConfig } from "@playwright/test";

export default defineConfig({
	testDir: "tests/system",
	fullyParallel: false,
	workers: 1,
	timeout: 60 * 1000,
	reporter: [["list"]],
	use: {
		baseURL: process.env.ST_BASE_URL || "http://localhost:8080",
		browserName: "chromium",
		viewport: { width: 1920, height: 1080 },
	},
});
