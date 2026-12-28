/** Boot the Node server with a throwaway data dir and prove it serves.
 * Replaces the Next standalone payload gate: the server is the app. */
import { spawn } from "node:child_process";
import * as fs from "node:fs";
import * as os from "node:os";
import * as path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const home = fs.mkdtempSync(path.join(os.tmpdir(), "galileo-smoke-server-"));
const dataDir = path.join(home, "data");
fs.mkdirSync(dataDir, { recursive: true });
const port = 3200 + Math.floor(Math.random() * 200);
const child = spawn(process.execPath, ["--import", "./server/register.mjs", "server/index.ts"], {
	cwd: root,
	env: { ...process.env, GALILEO_HOST: "127.0.0.1", GALILEO_PORT: String(port), GALILEO_DATA_DIR: dataDir, GALILEO_AUTH_FILE: path.join(home, "auth.json"), GALILEO_IGNORE_ENV_KEYS: "1" },
	stdio: ["ignore", "pipe", "pipe"],
});
let logs = "";
child.stdout.on("data", (chunk) => { logs += chunk; });
child.stderr.on("data", (chunk) => { logs += chunk; });
const deadline = Date.now() + 60_000;
try {
	while (!logs.includes("galileo listening") && Date.now() < deadline) {
		if (child.exitCode !== null) throw new Error(`server exited ${child.exitCode}\n${logs}`);
		await new Promise((resolve) => setTimeout(resolve, 100));
	}
	if (!logs.includes("galileo listening")) throw new Error(`server did not start\n${logs}`);
	for (const [path, expect] of [["/", 200], ["/api/auth/status", 200], ["/api/settings", 401], ["/api/themes", 401], ["/api/graph/status", 401], 	["/api/nope", 401]] ) {
		const response = await fetch(`http://127.0.0.1:${port}${path}`, { signal: AbortSignal.timeout(10_000) });
		if (response.status !== expect) throw new Error(`GET ${path} → ${response.status}, expected ${expect}`);
		console.log(`GET ${path} → ${response.status}`);
	}
	const crossSite = await fetch(`http://127.0.0.1:${port}/api/chats`, {
		method: "POST",
		headers: { origin: "https://evil.example", "sec-fetch-site": "cross-site" },
		signal: AbortSignal.timeout(10_000),
	});
	if (crossSite.status !== 403) throw new Error(`cross-site POST → ${crossSite.status}, expected 403`);
	console.log("cross-site POST → 403");
	console.log("[smoke-server] passed");
} finally {
	child.kill("SIGTERM");
	await new Promise((resolve) => child.once("exit", resolve));
	fs.rmSync(home, { recursive: true, force: true });
}