import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "acorn";
import { describe, expect, it } from "vitest";

// 設計書 1.3・2.2:TV 画面は ES2017 相当で書き、ビルドしない
const ROOT = resolve(process.cwd(), "web/tv/js") + "/";

function jsFiles(dir) {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		return statSync(path).isDirectory() ? jsFiles(path) : path.endsWith(".js") ? [path] : [];
	});
}

describe("TV 画面の JavaScript は ES2017 の書き方だけで書く", () => {
	it.each(jsFiles(ROOT).map((p) => [p.slice(ROOT.length), p]))("%s", (_name, path) => {
		// ES2018 以降の構文(?. ?? ** の代入 など)があると、ここで構文エラーになる
		expect(() => parse(readFileSync(path, "utf8"), { ecmaVersion: 2017, sourceType: "module" })).not.toThrow();
	});

	it("対象のファイルが見つかる", () => {
		expect(jsFiles(ROOT).length).toBeGreaterThanOrEqual(6);
	});
});
