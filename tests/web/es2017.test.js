import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "acorn";
import { describe, expect, it } from "vitest";

// 設計書 1.3・2.2:TV 画面(と、そろえてスマホ画面・共通の web/shared/js)は ES2017 相当で書き、ビルドしない
const ROOT = resolve(process.cwd(), "web") + "/";
const DIRS = ["tv/js", "remote/js", "shared/js"].map((d) => join(ROOT, d));

function jsFiles(dir) {
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		return statSync(path).isDirectory() ? jsFiles(path) : path.endsWith(".js") ? [path] : [];
	});
}

describe("画面の JavaScript は ES2017 の書き方だけで書く", () => {
	it.each(DIRS.flatMap(jsFiles).map((p) => [p.slice(ROOT.length), p]))("%s", (_name, path) => {
		// ES2018 以降の構文(?. ?? オブジェクトのスプレッド {...a} など)があると、ここで構文エラーになる。
		// 確かめるのは書き方だけ。新しい関数(structuredClone など)を使っていても、ここでは見つけられない
		expect(() => parse(readFileSync(path, "utf8"), { ecmaVersion: 2017, sourceType: "module" })).not.toThrow();
	});

	it("対象のファイルが見つかる", () => {
		expect(DIRS.flatMap(jsFiles).length).toBeGreaterThanOrEqual(9);
	});
});
