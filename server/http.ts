import { createReadStream, existsSync, promises as fs } from "node:fs";
import { extname, join, normalize, resolve, sep } from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import type { IncomingMessage, ServerResponse } from "node:http";

const MIME: Record<string, string> = {
	".html": "text/html; charset=utf-8",
	".js": "text/javascript; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".json": "application/json; charset=utf-8",
	".svg": "image/svg+xml",
	".png": "image/png",
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".gif": "image/gif",
	".webp": "image/webp",
	".ico": "image/x-icon",
	".ttf": "font/ttf",
	".woff": "font/woff",
	".woff2": "font/woff2",
	".map": "application/json; charset=utf-8",
	".wasm": "application/wasm",
	".txt": "text/plain; charset=utf-8",
	".xml": "application/xml; charset=utf-8",
};

export function toRequest(req: IncomingMessage): Request {
	const host = req.headers.host ?? "localhost";
	const forwardedProto = typeof req.headers["x-forwarded-proto"] === "string" ? req.headers["x-forwarded-proto"].split(",")[0]!.trim().toLowerCase() : undefined;
	const protocol = forwardedProto === "https" || forwardedProto === "http" ? forwardedProto
		: req.socket instanceof Object && "encrypted" in req.socket && (req.socket as { encrypted?: boolean }).encrypted ? "https" : "http";
	const url = new URL(req.url ?? "/", `${protocol}://${host}`);
	const headers = new Headers();
	for (const [name, value] of Object.entries(req.headers)) {
		if (value === undefined) continue;
		if (Array.isArray(value)) for (const entry of value) headers.append(name, entry);
		else headers.set(name, value);
	}
	const controller = new AbortController();
	const abort = () => { if (!controller.signal.aborted) controller.abort(); };
	req.on("aborted", abort);
	req.on("close", () => { if (!req.complete) abort(); });
	const hasBody = req.method !== "GET" && req.method !== "HEAD";
	const init: RequestInit & { duplex?: string } = { method: req.method ?? "GET", headers, signal: controller.signal };
	if (hasBody) {
		init.body = Readable.toWeb(req) as ReadableStream<Uint8Array>;
		init.duplex = "half";
	}
	return new Request(url, init);
}

export async function sendResponse(res: ServerResponse, response: Response): Promise<void> {
	res.statusCode = response.status;
	for (const [name, value] of response.headers) {
		if (name.toLowerCase() === "set-cookie") continue;
		res.setHeader(name, value);
	}
	const cookies = response.headers.getSetCookie?.() ?? [];
	if (cookies.length) res.setHeader("set-cookie", cookies);
	if (!response.body || res.req?.method === "HEAD") {
		res.end();
		return;
	}
	try {
		await pipeline(Readable.fromWeb(response.body as never), res);
	} catch (error) {
		if (!res.destroyed) res.destroy(error as Error);
	}
}

export function jsonResponse(body: unknown, status = 200): Response {
	return Response.json(body, { status });
}

export async function serveFile(res: ServerResponse, filePath: string): Promise<boolean> {
	if (!existsSync(filePath)) return false;
	const stat = await fs.stat(filePath).catch(() => null);
	if (!stat?.isFile()) return false;
	res.setHeader("Content-Type", MIME[extname(filePath).toLowerCase()] ?? "application/octet-stream");
	res.setHeader("Content-Length", String(stat.size));
	res.setHeader("Cache-Control", filePath.endsWith(".html") ? "no-cache" : "public, max-age=3600");
	if (res.req?.method === "HEAD") {
		res.end();
		return true;
	}
	try {
		await pipeline(createReadStream(filePath), res);
	} catch (error) {
		if (!res.destroyed) res.destroy(error as Error);
	}
	return true;
}

/** Serve a static file from `dir`, or `fallback` (the SPA shell) for
 * navigation requests. Path traversal is rejected by the resolve check. */
export async function serveStatic(res: ServerResponse, dir: string, pathname: string, fallback: string | null): Promise<boolean> {
	const root = resolve(dir);
	const decoded = decodeURIComponent(pathname);
	const target = normalize(join(root, decoded));
	if (target !== root && !target.startsWith(root + sep)) return false;
	if (await serveFile(res, target)) return true;
	if (fallback && !extname(decoded)) return serveFile(res, fallback);
	return false;
}

/** Inject the first-paint theme into the SPA shell: class + color vars on
 * <html>, and the appearance/theme JSON for the client providers. */
export async function serveShell(res: ServerResponse, shellPath: string, boot: { appearance?: unknown; theme: unknown; vars: Record<string, string> }): Promise<void> {
	const html = await fs.readFile(shellPath, "utf8");
	const theme = boot.theme as { mode?: string };
	const vars = Object.entries(boot.vars).map(([key, value]) => `${key}: ${value}`).join("; ");
	const payload = JSON.stringify({ appearance: boot.appearance ?? null, theme: boot.theme });
	const injected = html
		.replace("<html", `<html lang="en" class="${theme.mode ?? ""}" style="${vars}" data-galileo-theme-boot='${payload}'`)
		.replace("</head>", `<script>window.__GALILEO_THEME_BOOT__=${payload.replace(/</g, "\\u003c")};</script></head>`);
	res.statusCode = 200;
	res.setHeader("Content-Type", "text/html; charset=utf-8");
	res.setHeader("Cache-Control", "no-cache");
	res.end(injected);
}