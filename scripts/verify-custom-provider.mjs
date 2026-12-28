/** End-to-end verification that the custom endpoint is per-user at
 * runtime: admin connects a keyless local endpoint; brother's catalog
 * must not show it, and admin's must. */
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";
import { createServer } from "node:http";

const root = path.resolve(import.meta.dirname, "..");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "galileo-custom-provider-"));
const dataDir = path.join(home, "data");
fs.mkdirSync(dataDir, { recursive: true });
const port = 3400 + Math.floor(Math.random() * 200);
const base = `http://127.0.0.1:${port}`;

// Fake OpenAI-compatible endpoint (keyless).
const fake = createServer((req, res) => {
	if (req.url === "/v1/models") {
		res.writeHead(200, { "content-type": "application/json" });
		res.end(JSON.stringify({ data: [{ id: "local-model-1" }, { id: "local-model-2" }] }));
		return;
	}
	res.writeHead(404); res.end();
});
await new Promise((resolve) => fake.listen(0, "127.0.0.1", resolve));
const fakePort = fake.address().port;
const endpoint = `http://127.0.0.1:${fakePort}/v1`;

const child = spawn(process.execPath, ["--import", "./server/register.mjs", "server/index.ts"], {
	cwd: root,
	env: { ...process.env, GALILEO_HOST: "127.0.0.1", GALILEO_PORT: String(port), GALILEO_DATA_DIR: dataDir, GALILEO_IGNORE_ENV_KEYS: "1" },
	stdio: ["ignore", "pipe", "pipe"],
});
let logs = "";
child.stdout.on("data", (chunk) => { logs += chunk; });
child.stderr.on("data", (chunk) => { logs += chunk; });
function assert(condition, message) {
	if (!condition) throw new Error(`ASSERT FAILED: ${message}\nserver logs:\n${logs}`);
	console.log(`ok: ${message}`);
}
async function login(username, password) {
	const res = await fetch(`${base}/api/auth/login`, {
		method: "POST", headers: { "content-type": "application/json" },
		body: JSON.stringify({ username, password }),
	});
	assert(res.ok, `login ${username} → ${res.status}`);
	return res.headers.get("set-cookie")?.split(";")[0] ?? "";
}
async function api(cookie, path, init = {}) {
	const res = await fetch(`${base}${path}`, { ...init, headers: { cookie, ...(init.headers ?? {}) } });
	return { status: res.status, headers: res.headers, body: await res.json().catch(() => null) };
}
try {
	const deadline = Date.now() + 60_000;
	while (!logs.includes("galileo listening") && Date.now() < deadline) {
		if (child.exitCode !== null) throw new Error(`server exited ${child.exitCode}\n${logs}`);
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	const adminCookie = await login("admin", "password123");
	const created = await api(adminCookie, "/api/auth/users", {
		method: "POST", headers: { "content-type": "application/json" },
		body: JSON.stringify({ username: "brother", password: "password123" }),
	});
	assert(created.status === 201, "admin creates brother");
	const brotherCookie = await login("brother", "password123");

	const before = await api(adminCookie, "/api/custom-provider");
	assert(before.status === 200, "admin GET /api/custom-provider");
	const etag = before.headers.get("etag");
	assert(Boolean(etag), "custom-provider response carries an etag");
	const connect = await api(adminCookie, "/api/custom-provider", {
		method: "POST",
		headers: { "content-type": "application/json", origin: base, "if-match": etag },
		body: JSON.stringify({ baseUrl: endpoint, authMode: "keyless", manualModels: [] }),
	});
	assert(connect.status === 200, `admin connects custom endpoint → ${connect.status} ${JSON.stringify(connect.body)}`);
	assert(Array.isArray(connect.body?.models) && connect.body.models.length === 2, "discovery found both models");

	const adminModels = await api(adminCookie, "/api/models");
	assert(adminModels.body?.providers?.find((p) => p.id === "custom")?.keyPresent === true, "admin's catalog shows custom provider");
	assert(adminModels.body?.models?.some((m) => m.provider === "custom" && m.id === "local-model-1"), "admin's catalog lists custom models");

	const brotherModels = await api(brotherCookie, "/api/models");
	assert(!brotherModels.body?.providers?.some((p) => p.id === "custom"), "brother's catalog has no custom provider");
	assert(!brotherModels.body?.models?.some((m) => m.provider === "custom"), "brother's catalog has no custom models");

	console.log("[verify-custom-provider] passed");
	child.kill("SIGTERM");
	await new Promise((resolve) => child.once("exit", resolve));
} catch (error) {
	console.error(error);
	child.kill("SIGKILL");
	process.exit(1);
} finally {
	fake.close();
	fs.rmSync(home, { recursive: true, force: true });
}
