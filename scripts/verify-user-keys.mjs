/** End-to-end verification of per-user keys: boot the real server with a
 * seeded legacy auth.json, prove migration to the first admin, strict
 * isolation between accounts, and the hidden env fallback. */
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "galileo-user-keys-"));
const dataDir = path.join(home, "data");
fs.mkdirSync(dataDir, { recursive: true });
fs.writeFileSync(path.join(home, "auth.json"), JSON.stringify({
	OPENAI_API_KEY: "sk-admin-openai-key-1234567890",
	TAVILY_API_KEY: "tvly-admin-tavily-key-1234567890",
}, null, 2));
const port = 3300 + Math.floor(Math.random() * 200);
const child = spawn(process.execPath, ["--import", "./server/register.mjs", "server/index.ts"], {
	cwd: root,
	env: {
		...process.env, GALILEO_HOST: "127.0.0.1", GALILEO_PORT: String(port),
		GALILEO_DATA_DIR: dataDir, GALILEO_AUTH_FILE: path.join(home, "auth.json"),
		TAVILY_API_KEY: "tvly-env-fallback-key-1234567890",
		BRAVE_API_KEY: "brave-env-fallback-key-123456",
	},
	stdio: ["ignore", "pipe", "pipe"],
});
let logs = "";
child.stdout.on("data", (chunk) => { logs += chunk; });
child.stderr.on("data", (chunk) => { logs += chunk; });

const base = `http://127.0.0.1:${port}`;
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
	return { status: res.status, body: await res.json().catch(() => null) };
}
const keyRow = (body, id) => body?.keys?.find((k) => k.id === id);

try {
	const deadline = Date.now() + 60_000;
	while (!logs.includes("galileo listening") && Date.now() < deadline) {
		if (child.exitCode !== null) throw new Error(`server exited ${child.exitCode}\n${logs}`);
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	assert(logs.includes("galileo listening"), "server started");

	// First login creates the admin; migration runs on the next boot, so
	// restart once to prove the deferred path.
	child.kill("SIGTERM");
	await new Promise((resolve) => child.once("exit", resolve));
	const child2 = spawn(process.execPath, ["--import", "./server/register.mjs", "server/index.ts"], {
		cwd: root,
		env: {
			...process.env, GALILEO_HOST: "127.0.0.1", GALILEO_PORT: String(port),
			GALILEO_DATA_DIR: dataDir, GALILEO_AUTH_FILE: path.join(home, "auth.json"),
			TAVILY_API_KEY: "tvly-env-fallback-key-1234567890",
			BRAVE_API_KEY: "brave-env-fallback-key-123456",
		},
		stdio: ["ignore", "pipe", "pipe"],
	});
	let logs2 = "";
	child2.stdout.on("data", (chunk) => { logs2 += chunk; });
	child2.stderr.on("data", (chunk) => { logs2 += chunk; });
	const deadline2 = Date.now() + 60_000;
	while (!logs2.includes("galileo listening") && Date.now() < deadline2) {
		if (child2.exitCode !== null) throw new Error(`server2 exited ${child2.exitCode}\n${logs2}`);
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	// The first boot's login never happened before the kill above, so this
	// login is the actual first-admin creation (migration via the hook).
	const adminCookie = await login("admin", "password123");

	const adminKeys = await api(adminCookie, "/api/keys");
	assert(keyRow(adminKeys.body, "OPENAI_API_KEY")?.present === true, "admin sees migrated OPENAI_API_KEY");
	assert(keyRow(adminKeys.body, "OPENAI_API_KEY")?.source === "file", "migrated key reports source file");
	assert(keyRow(adminKeys.body, "TAVILY_API_KEY")?.present === true, "admin sees migrated TAVILY_API_KEY");
	assert(keyRow(adminKeys.body, "BRAVE_API_KEY")?.present !== true, "env BRAVE_API_KEY not present in admin's key list");
	assert(keyRow(adminKeys.body, "BRAVE_API_KEY")?.source !== "env", "env BRAVE_API_KEY never reports source env");
	assert(JSON.stringify(adminKeys.body).includes("sk-admin") === false, "no plaintext key in GET /api/keys");

	const created = await api(adminCookie, "/api/auth/users", {
		method: "POST", headers: { "content-type": "application/json" },
		body: JSON.stringify({ username: "brother", password: "password123" }),
	});
	assert(created.status === 201, `admin creates brother → ${created.status}`);
	const brotherCookie = await login("brother", "password123");

	const brotherKeys = await api(brotherCookie, "/api/keys");
	assert(keyRow(brotherKeys.body, "OPENAI_API_KEY")?.present !== true, "brother does not see admin's OPENAI_API_KEY");
	assert(keyRow(brotherKeys.body, "TAVILY_API_KEY")?.present !== true, "brother does not see admin's TAVILY_API_KEY");
	assert(keyRow(brotherKeys.body, "BRAVE_API_KEY")?.present !== true, "env BRAVE_API_KEY not present for brother either");

	const brotherSearch = await api(brotherCookie, "/api/search");
	assert(brotherSearch.body?.available === true, "brother's search works via hidden env fallback");

	const brotherModels = await api(brotherCookie, "/api/models");
	assert(brotherModels.body?.providers?.find((p) => p.id === "openai")?.keyPresent !== true, "brother's catalog does not federate admin's OpenAI");
	const adminModels = await api(adminCookie, "/api/models");
	assert(adminModels.body?.providers?.find((p) => p.id === "openai")?.keyPresent === true, "admin's catalog federates their OpenAI");

	const saved = await api(brotherCookie, "/api/keys/BRAVE_API_KEY", {
		method: "PUT", headers: { "content-type": "application/json" },
		body: JSON.stringify({ value: "brother-brave-key-12345" }),
	});
	assert(saved.status === 200 && saved.body?.status?.present === true, "brother saves his own BRAVE_API_KEY");
	const adminAfter = await api(adminCookie, "/api/keys");
	assert(keyRow(adminAfter.body, "BRAVE_API_KEY")?.present !== true, "admin still does not see brother's BRAVE_API_KEY");

	const removed = await api(brotherCookie, "/api/keys/BRAVE_API_KEY", { method: "DELETE" });
	assert(removed.status === 200 && removed.body?.status?.present === false, "brother deletes his BRAVE_API_KEY");
	const brotherSearch2 = await api(brotherCookie, "/api/search");
	assert(brotherSearch2.body?.available === true, "env fallback still serves brother after delete");

	console.log("[verify-user-keys] passed");
	child2.kill("SIGTERM");
	await new Promise((resolve) => child2.once("exit", resolve));
} catch (error) {
	console.error(error);
	child.kill("SIGKILL");
	process.exit(1);
} finally {
	fs.rmSync(home, { recursive: true, force: true });
}
