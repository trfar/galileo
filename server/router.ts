import { apiRequestRefusal } from "../src/server/desktop-access.ts";
import { clientIp, parseSessionCookie, requestIsSecure, resolveSession } from "../src/server/auth.ts";
import { runWithContext } from "../src/server/request-context.ts";
import { jsonResponse, sendResponse, toRequest } from "./http.ts";
import type { IncomingMessage, ServerResponse } from "node:http";

export interface RouteEntry {
	pattern: string;
	file: string;
}

export const ROUTES: RouteEntry[] = [
	{ pattern: "/api/activity", file: "./handlers/activity/route.ts" },
	{ pattern: "/api/auth/status", file: "./handlers/auth/status.ts" },
	{ pattern: "/api/auth/login", file: "./handlers/auth/login.ts" },
	{ pattern: "/api/auth/me", file: "./handlers/auth/me.ts" },
	{ pattern: "/api/auth/users", file: "./handlers/auth/users.ts" },
	{ pattern: "/api/activity/abort", file: "./handlers/activity/abort/route.ts" },
	{ pattern: "/api/antigravity", file: "./handlers/antigravity/route.ts" },
	{ pattern: "/api/chat", file: "./handlers/chat/route.ts" },
	{ pattern: "/api/chats", file: "./handlers/chats/route.ts" },
	{ pattern: "/api/chats/:id", file: "./handlers/chats/[id]/route.ts" },
	{ pattern: "/api/chats/:id/artifact-ui", file: "./handlers/chats/[id]/artifact-ui/route.ts" },
	{ pattern: "/api/chats/:id/dismiss", file: "./handlers/chats/[id]/dismiss/route.ts" },
	{ pattern: "/api/chats/:id/images/:snapshotId", file: "./handlers/chats/[id]/images/[snapshotId]/route.ts" },
	{ pattern: "/api/chats/:id/markdown", file: "./handlers/chats/[id]/markdown/route.ts" },
	{ pattern: "/api/chats/:id/settings", file: "./handlers/chats/[id]/settings/route.ts" },
	{ pattern: "/api/chats/:id/side-chats", file: "./handlers/chats/[id]/side-chats/route.ts" },
	{ pattern: "/api/chats/:id/side-chats/:threadId", file: "./handlers/chats/[id]/side-chats/[threadId]/route.ts" },
	{ pattern: "/api/chats/:id/side-chats/:threadId/stop", file: "./handlers/chats/[id]/side-chats/[threadId]/stop/route.ts" },
	{ pattern: "/api/chats/:id/steer", file: "./handlers/chats/[id]/steer/route.ts" },
	{ pattern: "/api/chats/:id/stream", file: "./handlers/chats/[id]/stream/route.ts" },
	{ pattern: "/api/claude-code", file: "./handlers/claude-code/route.ts" },
	{ pattern: "/api/custom-provider", file: "./handlers/custom-provider/route.ts" },
	{ pattern: "/api/events", file: "./handlers/events/route.ts" },
	{ pattern: "/api/graph", file: "./handlers/graph/route.ts" },
	{ pattern: "/api/graph/costs", file: "./handlers/graph/costs/route.ts" },
	{ pattern: "/api/graph/coverage/extract", file: "./handlers/graph/coverage/extract/route.ts" },
	{ pattern: "/api/graph/import", file: "./handlers/graph/import/route.ts" },
	{ pattern: "/api/graph/nodes/:id", file: "./handlers/graph/nodes/[id]/route.ts" },
	{ pattern: "/api/graph/positions", file: "./handlers/graph/positions/route.ts" },
	{ pattern: "/api/graph/render-settings", file: "./handlers/graph/render-settings/route.ts" },
	{ pattern: "/api/graph/sources", file: "./handlers/graph/sources/route.ts" },
	{ pattern: "/api/graph/sources/folders/:id", file: "./handlers/graph/sources/folders/[id]/route.ts" },
	{ pattern: "/api/graph/status", file: "./handlers/graph/status/route.ts" },
	{ pattern: "/api/jobs", file: "./handlers/jobs/route.ts" },
	{ pattern: "/api/keys", file: "./handlers/keys/route.ts" },
	{ pattern: "/api/keys/:id", file: "./handlers/keys/[id]/route.ts" },
	{ pattern: "/api/models", file: "./handlers/models/route.ts" },
	{ pattern: "/api/plugin-catalog", file: "./handlers/plugin-catalog/route.ts" },
	{ pattern: "/api/plugin-catalog/:id", file: "./handlers/plugin-catalog/[id]/route.ts" },
	{ pattern: "/api/plugin-catalog/:id/image", file: "./handlers/plugin-catalog/[id]/image/route.ts" },
	{ pattern: "/api/plugin-catalog/:id/update", file: "./handlers/plugin-catalog/[id]/update/route.ts" },
	{ pattern: "/api/plugins", file: "./handlers/plugins/route.ts" },
	{ pattern: "/api/plugins/:id", file: "./handlers/plugins/[id]/route.ts" },
	{ pattern: "/api/plugins/:id/assets/*file", file: "./handlers/plugins/[id]/assets/[...file]/route.ts" },
	{ pattern: "/api/plugins/:id/call", file: "./handlers/plugins/[id]/call/route.ts" },
	{ pattern: "/api/plugins/:id/documents/markdown", file: "./handlers/plugins/[id]/documents/markdown/route.ts" },
	{ pattern: "/api/search", file: "./handlers/search/route.ts" },
	{ pattern: "/api/settings", file: "./handlers/settings/route.ts" },
	{ pattern: "/api/settings/:section", file: "./handlers/settings/[section]/route.ts" },
	{ pattern: "/api/settings/prompts", file: "./handlers/settings/prompts/route.ts" },
	{ pattern: "/api/settings/prompts/*segment", file: "./handlers/settings/prompts/[...segment]/route.ts" },
	{ pattern: "/api/stt/custom-key", file: "./handlers/stt/custom-key/route.ts" },
	{ pattern: "/api/stt/local", file: "./handlers/stt/local/route.ts" },
	{ pattern: "/api/stt/local/model", file: "./handlers/stt/local/model/route.ts" },
	{ pattern: "/api/stt/token", file: "./handlers/stt/token/route.ts" },
	{ pattern: "/api/stt/transcribe/:engine", file: "./handlers/stt/transcribe/[engine]/route.ts" },
	{ pattern: "/api/subscriptions", file: "./handlers/subscriptions/route.ts" },
	{ pattern: "/api/subscriptions/browser", file: "./handlers/subscriptions/browser/route.ts" },
	{ pattern: "/api/themes", file: "./handlers/themes/route.ts" },
	{ pattern: "/api/themes/:id", file: "./handlers/themes/[id]/route.ts" },
];

const METHODS = new Set(["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"]);
const GATE_EXEMPT = "/api/plugins/:id/documents/markdown";
const modules = new Map<string, Record<string, Function>>();

function specificity(pattern: string): number {
	return pattern.split("/").filter((segment) => segment && !segment.startsWith(":") && !segment.startsWith("*")).length * 100 + pattern.split("/").length;
}

const sorted = [...ROUTES].sort((a, b) => specificity(b.pattern) - specificity(a.pattern));

export function matchRoute(pathname: string): { entry: RouteEntry; params: Record<string, string | string[]> } | null {
	const parts = pathname.split("/").filter(Boolean);
	for (const entry of sorted) {
		const patternParts = entry.pattern.split("/").filter(Boolean);
		const params: Record<string, string | string[]> = {};
		let i = 0;
		let matched = true;
		for (; i < patternParts.length; i++) {
			const part = patternParts[i]!;
			if (part.startsWith("*")) {
				const rest = parts.slice(i);
				if (rest.length === 0) { matched = false; break; }
				params[part.slice(1)] = rest.map(decodeURIComponent);
				i = parts.length;
				break;
			}
			if (i >= parts.length) { matched = false; break; }
			if (part.startsWith(":")) params[part.slice(1)] = decodeURIComponent(parts[i]!);
			else if (part !== parts[i]) { matched = false; break; }
		}
		if (matched && i === parts.length) return { entry, params };
	}
	return null;
}

async function loadModule(file: string): Promise<Record<string, Function>> {
	let module = modules.get(file);
	if (!module) {
		module = await import(/* @vite-ignore */ file) as Record<string, Function>;
		modules.set(file, module);
	}
	return module;
}

export async function dispatchApi(req: IncomingMessage, res: ServerResponse, pathname: string): Promise<boolean> {
	const request = toRequest(req);
	const match = matchRoute(pathname);
	const isApi = pathname === "/api" || pathname.startsWith("/api/");
	if (isApi && (!match || match.entry.pattern !== GATE_EXEMPT)) {
		const refusal = apiRequestRefusal(request);
		if (refusal) {
			await sendResponse(res, Response.json({ error: refusal }, { status: 403, headers: { "Cache-Control": "no-store" } }));
			return true;
		}
	}
	const isAuthRoute = match?.entry.pattern.startsWith("/api/auth/") ?? false;
	const sessionUser = resolveSession(parseSessionCookie(req.headers.cookie ?? null));
	if (isApi && !isAuthRoute && !sessionUser) {
		await sendResponse(res, Response.json({ error: "Authentication required" }, { status: 401, headers: { "Cache-Control": "no-store" } }));
		return true;
	}
	if (!match) {
		await sendResponse(res, jsonResponse({ error: "Not found" }, 404));
		return true;
	}
	let module: Record<string, Function>;
	try {
		module = await loadModule(match.entry.file);
	} catch (error) {
		console.error(`[router] failed to load ${match.entry.file}:`, error);
		await sendResponse(res, jsonResponse({ error: "Internal Server Error" }, 500));
		return true;
	}
	const method = (req.method ?? "GET").toUpperCase();
	const handler = module[method] ?? (method === "HEAD" ? module.GET : undefined);
	if (typeof handler !== "function") {
		const allow = Object.keys(module).filter((key) => METHODS.has(key)).sort().join(", ");
		const response = jsonResponse({ error: "Method Not Allowed" }, 405);
		response.headers.set("Allow", allow);
		await sendResponse(res, response);
		return true;
	}
	try {
		const context = { userId: sessionUser?.id ?? "local", ip: clientIp(req), secure: requestIsSecure(req), authenticated: sessionUser !== null };
		const response = await runWithContext(context, () => handler(request, { params: Promise.resolve(match.params) })) as Response;
		await sendResponse(res, response);
	} catch (error) {
		console.error(`[router] ${method} ${pathname} failed:`, error);
		if (!res.headersSent) await sendResponse(res, jsonResponse({ error: "Internal Server Error" }, 500));
		else if (!res.destroyed) res.destroy(error as Error);
	}
	return true;
}