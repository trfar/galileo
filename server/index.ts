import { createServer } from "node:http";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { dispatchApi } from "./router.ts";
import { serveShell, serveStatic } from "./http.ts";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const distDir = join(root, "web", "dist");

export async function boot(): Promise<void> {
	(await import("node:net")).setDefaultAutoSelectFamilyAttemptTimeout(2000);
	const { getDb } = await import("../src/store/db.ts");
	getDb();
	const { initializeModelCatalog } = await import("../src/server/remote-model-catalog.ts");
	initializeModelCatalog();
	const { initializePlugins } = await import("../src/server/plugins.ts");
	try { await initializePlugins(); }
	catch (error) { console.error("[plugins] Initialization failed; plugin management will report the error:", error); }
}

export function createAppServer() {
	const server = createServer(async (req, res) => {
		try {
			const pathname = new URL(req.url ?? "/", "http://localhost").pathname;
			if (pathname === "/api" || pathname.startsWith("/api/")) {
				await dispatchApi(req, res, pathname);
				return;
			}
			if (!existsSync(distDir)) {
				res.statusCode = 503;
				res.setHeader("Content-Type", "text/plain; charset=utf-8");
				res.end("Frontend not built yet. Run `npm run build:web` first.");
				return;
			}
			if (await serveStatic(res, distDir, pathname, null)) return;
			const { readThemeBoot } = await import("../src/server/theme-boot.ts");
			await serveShell(res, join(distDir, "index.html"), readThemeBoot());
		} catch (error) {
			console.error("[server] request failed:", error);
			if (!res.headersSent) {
				res.statusCode = 500;
				res.end("Internal Server Error");
			} else if (!res.destroyed) res.destroy(error as Error);
		}
	});
	return server;
}

async function main() {
	await boot();
	const host = process.env.LH_HOST ?? "127.0.0.1";
	const port = Number(process.env.LH_PORT ?? process.env.PORT ?? 3000);
	const server = createAppServer();
	server.listen(port, host, () => console.log(`galileo listening on http://${host}:${port}`));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
	main().catch((error) => { console.error(error); process.exit(1); });
}