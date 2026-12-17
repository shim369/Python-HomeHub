// IT-SEC:結合テストで確かめるセキュリティ(設計書 10.4:SEC-01・12・13)
import http from "node:http";
import { expect, test } from "@playwright/test";
import { PORT } from "../../playwright.config.js";
import { lanAddress, reset } from "./helpers.js";

test.beforeEach(async ({ request }) => {
	await reset(request);
});

test("IT-SEC-002 更新系の API は1分に120回まで。121回目は 429(SEC-12)", async ({ request }) => {
	let last = 0;
	for (let i = 0; i < 121; i++) {
		last = (await request.patch("/api/v1/devices/light-living/state", { data: { power: i % 2 === 0 } })).status();
		if (i < 120) {
			expect(last).toBe(200);
		}
	}
	expect(last).toBe(429);
});

/** SSE に接続し、ステータスコードが返ったら { status, close } を返す */
function openSse() {
	return new Promise((resolve, reject) => {
		const req = http.get({ host: "127.0.0.1", port: PORT, path: "/api/v1/events" }, (res) => {
			resolve({ status: res.statusCode, close: () => req.destroy() });
		});
		req.on("error", reject);
	});
}

test("IT-SEC-003 同じ IP からの SSE は10本まで。11本目は 429(SEC-13)", async () => {
	const opened = [];
	try {
		for (let i = 0; i < 10; i++) {
			opened.push(await openSse());
		}
		expect(opened.map((c) => c.status)).toEqual(Array(10).fill(200));
		const refused = await openSse();
		opened.push(refused);
		expect(refused.status).toBe(429);
	} finally {
		opened.forEach((c) => c.close());
	}
});

test("IT-SEC-004 LAN のスマホからトークンなしで API を呼ぶと 401(PIN の発行も。SEC-01)", async ({ playwright }) => {
	const lan = lanAddress();
	test.skip(!lan, "LAN の IP がない");
	const phone = await playwright.request.newContext({ baseURL: `http://${lan}:${PORT}` });
	expect((await phone.get("/api/v1/devices")).status()).toBe(401);
	// トークンがなければルートに届く前に 401。トークンを持つスマホからの PIN の発行は 403(pytest で確認)
	expect((await phone.post("/api/v1/pairing/pin")).status()).toBe(401);
	expect((await phone.get("/remote/")).status()).toBe(200); // 画面そのものは開ける
	await phone.dispose();
});
