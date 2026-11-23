// 画面の単体テスト(設計書 9.1)。pytest と同じ tests/ の下の web/ に置く
import { defineConfig } from "vitest/config";

export default defineConfig({
	test: {
		include: ["tests/web/**/*.test.js"],
		environment: "jsdom",
	},
});
