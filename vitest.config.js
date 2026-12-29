// 画面の単体テスト(設計書 9.1)。pytest と同じ tests/ の下の web/ に置く
import { defineConfig } from "vitest/config";

// 画面は端末の時刻帯で日時を出す。どこで流しても同じ結果になるよう、日本時間に固定する(6.3)
process.env.TZ = "Asia/Tokyo";

export default defineConfig({
	test: {
		include: ["tests/web/**/*.test.js"],
		environment: "jsdom",
	},
});
