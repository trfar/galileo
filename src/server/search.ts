/**
 * The search engines' server composition (search port + model slots wave,
 * 2026-09-20): search adapters behind the core port
 * (core/search.ts) + the live-engine resolution the settings UI and the
 * agent-layer tool both read.
 *
 * Owner decisions (2026-12-27, revised) baked in:
 *  - No default engine, no fixed preference order: the settings record's
 *    activation order (agent.search.order) governs priority — the first
 *    configured engine is main, the second is backup, the rest are further
 *    fallbacks. An engine is live iff configured: key present (auth store
 *    or env — env wins, keyed via server/keys.ts keyValue), Exa activated
 *    (agent.search.exaEnabled; keyless via the hosted MCP server), or a
 *    SearXNG base URL (settings record, else SEARXNG_BASE_URL env).
 *  - Fallback on error: the composed provider tries engines in order and
 *    falls through on failure (network, HTTP, invalid response). An empty
 *    result set is a success and never triggers fallback. No engine live
 *    = honestly unavailable (the tool says so).
 *  - Exa uses the hosted MCP server (https://mcp.exa.ai/mcp, tool
 *    web_search_exa) — keyless at a free IP rate limit; an EXA_API_KEY,
 *    when set, rides the x-api-key header. SearXNG is a plain
 *    GET /search?format=json against the configured instance.
 *
 * The adapters are injected dependencies (fetch-shaped) so the agent-layer
 * tool depends on the PORT only and tests never touch the network.
 */

import { SEARCH_ENGINES, type SearchEngineId, type SearchHit, type SearchProvider, type SearchStatus } from "../core/search.ts";
import { keyValue } from "./keys.ts";
import { effectiveSettings } from "./stores.ts";

/** The wire-callable shape the adapters close over (tests inject a stub). */
type FetchLike = (input: string, init: RequestInit) => Promise<Response>;

/** Tavily: POST https://api.tavily.com/search — Bearer auth in the
 *  Authorization header (the current documented scheme; the legacy
 *  api_key-in-body form is retired), query + max_results (0–20) in the
 *  JSON body. VERIFIED against docs.tavily.com's OpenAPI, 2026-09-20:
 *  response {results: [{title, url, content, score, …}]}, errors
 *  {detail: {error}}. */
export function tavilyProvider(apiKey: string, fetchFn: FetchLike = fetch): SearchProvider {
	return {
		id: "tavily",
		async search(query: string, count: number): Promise<SearchHit[]> {
			const resp = await fetchFn("https://api.tavily.com/search", {
				method: "POST",
				headers: {
					"content-type": "application/json",
					authorization: `Bearer ${apiKey}`,
				},
				body: JSON.stringify({ query, max_results: Math.min(count, 20) }),
				signal: AbortSignal.timeout(30_000),
			});
			if (!resp.ok) {
				const body = await resp.text();
				// Their error body is {detail: {error: "…"}} — surface the
				// message when present, else the raw slice.
				let detail = body.slice(0, 200);
				try {
					const parsed = JSON.parse(body) as { detail?: { error?: string } };
					if (parsed.detail?.error) detail = parsed.detail.error.slice(0, 200);
				} catch {
					/* keep the raw slice */
				}
				throw new Error(`Tavily search API ${resp.status}: ${detail}`);
			}
			const data = (await resp.json()) as {
				results?: Array<{ title?: string; url?: string; content?: string }>;
			};
			return (data.results ?? [])
				.filter((r) => typeof r.url === "string" && r.url)
				.map((r) => ({
					title: r.title ?? r.url ?? "",
					url: r.url ?? "",
					snippet: (r.content ?? "").replace(/\n/g, " ").slice(0, 500),
				}));
		},
	};
}

/** Brave: GET https://api.search.brave.com/res/v1/web/search with the
 *  key in the X-Subscription-Token header. VERIFIED against Brave's
 *  dashboard docs, 2026-09-20: count max 20; response
 *  {web: {results: [{title, url, description, …}]}}. */
export function braveProvider(apiKey: string, fetchFn: FetchLike = fetch): SearchProvider {
	return {
		id: "brave",
		async search(query: string, count: number): Promise<SearchHit[]> {
			const url = new URL("https://api.search.brave.com/res/v1/web/search");
			url.searchParams.set("q", query);
			url.searchParams.set("count", String(Math.min(count, 20)));
			const resp = await fetchFn(url.toString(), {
				headers: {
					accept: "application/json",
					"x-subscription-token": apiKey,
				},
				signal: AbortSignal.timeout(30_000),
			});
			if (!resp.ok) {
				const body = await resp.text();
				throw new Error(`Brave search API ${resp.status}: ${body.slice(0, 200)}`);
			}
			const data = (await resp.json()) as {
				web?: { results?: Array<{ title?: string; url?: string; description?: string }> };
			};
			return (data.web?.results ?? [])
				.filter((r) => typeof r.url === "string" && r.url)
				.map((r) => ({
					title: r.title ?? r.url ?? "",
					url: r.url ?? "",
					snippet: (r.description ?? "").replace(/\n/g, " ").slice(0, 500),
				}));
		},
	};
}

/** Invalid JSON must not echo provider response bodies into tool results. */
async function searchJson(response: Response, label: string): Promise<unknown> {
	try {
		return await response.json();
	} catch {
		throw new Error(`${label} search API returned an invalid response`);
	}
}

/** Exa's hosted MCP server (https://mcp.exa.ai/mcp, tool web_search_exa):
 *  keyless at a free IP rate limit (about 50 searches/day, 2/second —
 *  server-side defaults, may change); an API key, when set, rides the
 *  x-api-key header and lifts the limits. The server answers SSE
 *  `data:` lines carrying a JSON-RPC result whose first content block is
 *  text: result blocks separated by "\n\n---\n\n", each starting with
 *  "Title: …\nURL: …" followed by Highlights. Errors arrive as HTTP
 *  non-2xx, a JSON-RPC `error`, or result.isError — all surfaced as
 *  throws (429 keeps its rate-limit hint). Never echo error bodies. */
export function exaProvider(apiKey: string | undefined, fetchFn: FetchLike = fetch): SearchProvider {
	return {
		id: "exa",
		async search(query: string, count: number): Promise<SearchHit[]> {
			const resp = await fetchFn("https://mcp.exa.ai/mcp", {
				method: "POST",
				headers: {
					"content-type": "application/json",
					accept: "application/json, text/event-stream",
					...(apiKey ? { "x-api-key": apiKey } : {}),
				},
				body: JSON.stringify({
					jsonrpc: "2.0",
					id: 1,
					method: "tools/call",
					params: {
						name: "web_search_exa",
						arguments: { query, numResults: Math.min(10, Math.max(1, Math.floor(count))), type: "auto", livecrawl: "fallback" },
					},
				}),
				signal: AbortSignal.timeout(30_000),
			});
			if (!resp.ok) {
				throw new Error(resp.status === 429
					? "Exa search API 429: free rate limit reached — add an EXA_API_KEY or wait"
					: `Exa search API ${resp.status}`);
			}
			const text = await exaMcpText(resp);
			return exaParseHits(text, count);
		},
	};
}

/** Extract the first text content block from an SSE JSON-RPC response,
 *  throwing on JSON-RPC errors and tool errors (HTTP 200 carriers). */
async function exaMcpText(resp: Response): Promise<string> {
	const body = await resp.text();
	for (const line of body.split("\n")) {
		const data = line.startsWith("data: ") ? line.slice(6) : line.startsWith("data:") ? line.slice(5).trimStart() : null;
		if (!data) continue;
		let parsed: unknown;
		try {
			parsed = JSON.parse(data);
		} catch {
			throw new Error("Exa search API returned an invalid response");
		}
		if (!parsed || typeof parsed !== "object") throw new Error("Exa search API returned an invalid response");
		const rpc = parsed as { error?: { message?: unknown }; result?: { isError?: unknown; content?: unknown[] } };
		if (rpc.error) {
			throw new Error(`Exa search API error: ${typeof rpc.error.message === "string" ? rpc.error.message.slice(0, 200) : "unknown error"}`);
		}
		if (rpc.result?.isError) {
			const block = rpc.result.content?.find((c): c is { type?: unknown; text?: unknown } => !!c && typeof c === "object");
			throw new Error(`Exa search API error: ${typeof block?.text === "string" ? block.text.slice(0, 200) : "unknown error"}`);
		}
		const block = rpc.result?.content?.find((c): c is { type?: unknown; text?: unknown } => !!c && typeof c === "object" && (c as { type?: unknown }).type === "text");
		if (block && typeof block.text === "string" && block.text) return block.text;
	}
	throw new Error("Exa search API returned an invalid response");
}

/** Parse the MCP text blocks into SearchHit rows: blocks split on
 *  "\n\n---\n\n", each with "Title:" / "URL:" header lines and the rest as
 *  the snippet (bounded like the other adapters). */
function exaParseHits(text: string, count: number): SearchHit[] {
	const hits: SearchHit[] = [];
	for (const block of text.split("\n\n---\n\n")) {
		if (hits.length >= count) break;
		const title = /^Title:\s*(.+)$/m.exec(block)?.[1]?.trim();
		const url = /^URL:\s*(\S+)$/m.exec(block)?.[1]?.trim();
		if (!url) continue;
		try {
			const protocol = new URL(url).protocol;
			if (protocol !== "http:" && protocol !== "https:") continue;
		} catch { continue; }
		const snippet = block
			.split("\n")
			.filter((line) => !/^(Title|URL|Published|Author|Highlights):/.test(line))
			.join(" ")
			.replace(/\s+/g, " ")
			.trim()
			.slice(0, 500);
		hits.push({ title: title || url, url, snippet });
	}
	return hits;
}

/** SearXNG: GET {base}/search?q=…&format=json (the plain JSON API).
 *  The base URL is operator config (settings record or env), never model
 *  output. Instances must enable `json` in search.formats or the request
 *  answers 403. Response: {results: [{title, url, content, …}]}. */
export function searxngProvider(baseUrl: string, fetchFn: FetchLike = fetch): SearchProvider {
	return {
		id: "searxng",
		async search(query: string, count: number): Promise<SearchHit[]> {
			const base = baseUrl.trim().replace(/\/+$/, "");
			const url = new URL("/search", `${base}/`);
			url.searchParams.set("q", query);
			url.searchParams.set("format", "json");
			const resp = await fetchFn(url.toString(), {
				headers: { accept: "application/json" },
				signal: AbortSignal.timeout(30_000),
			});
			if (!resp.ok) throw new Error(`SearXNG search API ${resp.status}`);
			const data = await searchJson(resp, "SearXNG");
			if (!data || typeof data !== "object" || !Array.isArray((data as { results?: unknown }).results)) {
				throw new Error("SearXNG search API returned an invalid response");
			}
			const limit = Math.min(10, Math.max(1, Math.floor(count)));
			const hits: SearchHit[] = [];
			for (const result of (data as { results: unknown[] }).results) {
				if (hits.length >= limit) break;
				if (!result || typeof result !== "object") continue;
				const row = result as { title?: unknown; url?: unknown; content?: unknown; snippet?: unknown };
				const [hit] = searchHit(row.title, row.url, row.content ?? row.snippet);
				if (hit) hits.push(hit);
			}
			return hits;
		},
	};
}

/** Firecrawl's v2 search API: no scrapeOptions, so web_fetch still owns
 *  page bodies. Wire shape checked against the official 2026-11-03 snapshot;
 *  live account access and pricing are not inferred from configuration. */
export function firecrawlProvider(apiKey: string, fetchFn: FetchLike = fetch): SearchProvider {
	return {
		id: "firecrawl",
		async search(query: string, count: number): Promise<SearchHit[]> {
			const resp = await fetchFn("https://api.firecrawl.dev/v2/search", {
				method: "POST",
				headers: {
					"content-type": "application/json",
					authorization: `Bearer ${apiKey}`,
				},
				body: JSON.stringify({ query, limit: Math.min(100, Math.max(1, Math.floor(count))) }),
				signal: AbortSignal.timeout(30_000),
			});
			if (!resp.ok) throw new Error(`Firecrawl search API ${resp.status}`);
			const data = await searchJson(resp, "Firecrawl");
			if (!data || typeof data !== "object" || (data as { success?: unknown }).success !== true) {
				throw new Error("Firecrawl search API returned an invalid response");
			}
			const payload = (data as { data?: unknown }).data;
			if (!payload || typeof payload !== "object" || !Array.isArray((payload as { web?: unknown }).web)) {
				throw new Error("Firecrawl search API returned an invalid response");
			}
			return (payload as { web: unknown[] }).web.flatMap((result): SearchHit[] => {
				if (!result || typeof result !== "object") return [];
				const row = result as { title?: unknown; url?: unknown; description?: unknown };
				return searchHit(row.title, row.url, row.description);
			});
		},
	};
}

/** Hosted search only, adapted from chiranjivsethi's PR #81 (a216fa8).
 *  No local model URL, model registration, or provider-backed page fetch. */
export function ollamaProvider(apiKey: string, fetchFn: FetchLike = fetch): SearchProvider {
	return {
		id: "ollama",
		async search(query: string, count: number): Promise<SearchHit[]> {
			const resp = await fetchFn("https://ollama.com/api/web_search", {
				method: "POST",
				headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
				body: JSON.stringify({ query, max_results: Math.min(10, Math.max(1, Math.floor(count))) }),
				signal: AbortSignal.timeout(30_000),
			});
			if (!resp.ok) throw new Error(`Ollama search API ${resp.status}`);
			const data = await searchJson(resp, "Ollama");
			if (!data || typeof data !== "object" || !Array.isArray((data as { results?: unknown }).results)) {
				throw new Error("Ollama search API returned an invalid response");
			}
			return (data as { results: unknown[] }).results.flatMap((result): SearchHit[] => {
				if (!result || typeof result !== "object") return [];
				const row = result as { title?: unknown; url?: unknown; content?: unknown };
				return searchHit(row.title, row.url, row.content);
			});
		},
	};
}

const DEEPSEEK_RESPONSE_BYTES = 1024 * 1024;
const DEEPSEEK_MAX_RESULTS = 50;
const DEEPSEEK_MAX_URL_CHARS = 2048;
const DEEPSEEK_MAX_TITLE_CHARS = 500;

class DeepSeekResponseLimitError extends Error {}

/** Bound the decoded stream before parsing; Content-Length may be absent or
 * refer to compressed bytes. Cancellation also releases a pending read. */
async function readDeepSeekJson(response: Response, signal: AbortSignal): Promise<unknown> {
	const reader = response.body?.getReader();
	if (!reader) throw new SyntaxError("Missing search response body");
	const cancel = () => { void reader.cancel().catch(() => undefined); };
	const decoder = new TextDecoder();
	let bytes = 0;
	let text = "";
	signal.addEventListener("abort", cancel, { once: true });
	try {
		signal.throwIfAborted();
		for (;;) {
			const { done, value } = await reader.read();
			signal.throwIfAborted();
			if (done) break;
			bytes += value.byteLength;
			if (bytes > DEEPSEEK_RESPONSE_BYTES) throw new DeepSeekResponseLimitError();
			text += decoder.decode(value, { stream: true });
		}
		return JSON.parse(text + decoder.decode());
	} finally {
		signal.removeEventListener("abort", cancel);
		cancel();
		reader.releaseLock();
	}
}

function deepseekAbortError(signal: AbortSignal): Error {
	const timedOut = signal.reason instanceof DOMException && signal.reason.name === "TimeoutError";
	// The tool guard uses AbortError for both Stop and its outer deadline.
	return new Error(timedOut ? "DeepSeek search API timed out" : "DeepSeek search API request cancelled or timed out");
}

/** Standalone search uses its own credential; no retries or redirects. */
export function deepseekSearchProvider(
	apiKey: string,
	fetchFn: FetchLike = fetch,
	timeoutMs = 30_000,
): SearchProvider {
	return {
		id: "deepseek-search",
		async search(query: string, count: number, toolSignal?: AbortSignal): Promise<SearchHit[]> {
			if (toolSignal?.aborted) throw deepseekAbortError(toolSignal);
			if (typeof query !== "string" || query.length > 20_000 || !query.trim() || [...query].length > 10_000) {
				throw new Error("DeepSeek search query must be 1 to 10000 characters and cannot be blank");
			}
			if (!Number.isFinite(count)) throw new Error("DeepSeek search result count must be finite");
			const limit = Math.min(DEEPSEEK_MAX_RESULTS, Math.max(1, Math.floor(count)));

			const deadline = AbortSignal.timeout(timeoutMs);
			const signal = toolSignal ? AbortSignal.any([toolSignal, deadline]) : deadline;
			let resp: Response;
			try {
				resp = await fetchFn("https://api.deepseek.com/v1/tools/search", {
					method: "POST",
					redirect: "error",
					headers: {
						"content-type": "application/json",
						authorization: `Bearer ${apiKey}`,
					},
					body: JSON.stringify({ query, count: limit, need_content: false }),
					signal,
				});
			} catch {
				if (signal.aborted) throw deepseekAbortError(signal);
				throw new Error("DeepSeek search API request failed");
			}

			if (!resp.ok || signal.aborted) {
				void resp.body?.cancel().catch(() => undefined);
				if (signal.aborted) throw deepseekAbortError(signal);
				throw new Error(`DeepSeek search API ${resp.status}`);
			}

			let data: unknown;
			try {
				data = await readDeepSeekJson(resp, signal);
			} catch (err) {
				if (signal.aborted) throw deepseekAbortError(signal);
				if (err instanceof DeepSeekResponseLimitError) throw new Error("DeepSeek search API response is too large");
				if (err instanceof SyntaxError) throw new Error("DeepSeek search API returned an invalid response");
				throw new Error("DeepSeek search API request failed");
			}
			if (!data || typeof data !== "object" || !Array.isArray((data as { results?: unknown }).results)) {
				throw new Error("DeepSeek search API returned an invalid response");
			}

			const rawResults = (data as { results: unknown[] }).results;
			if (rawResults.length === 0) return [];
			const hits: SearchHit[] = [];
			for (const result of rawResults.slice(0, DEEPSEEK_MAX_RESULTS)) {
				if (!result || typeof result !== "object") continue;
				const row = result as { title?: unknown; url?: unknown; snippet?: unknown; summary?: unknown };
				// Drop an overlong URL rather than presenting a different link to the model.
				if (typeof row.url !== "string" || row.url.length > DEEPSEEK_MAX_URL_CHARS) continue;
				const primary = typeof row.snippet === "string" && row.snippet.trim() ? row.snippet : undefined;
				const fallback = typeof row.summary === "string" && row.summary.trim() ? row.summary : undefined;
				const [hit] = searchHit(row.title, row.url, primary ?? fallback ?? "");
				if (!hit) continue;
				hits.push({ ...hit, title: hit.title.slice(0, DEEPSEEK_MAX_TITLE_CHARS) });
				if (hits.length === limit) break;
			}
			if (hits.length === 0) throw new Error("DeepSeek search API returned an invalid response");
			return hits;
		},
	};
}

/** Match Exa's bounded result contract for the other new adapters. */
function searchHit(title: unknown, url: unknown, snippet: unknown): SearchHit[] {
	if (typeof url !== "string" || !url.trim()) return [];
	try {
		const protocol = new URL(url).protocol;
		if (protocol !== "http:" && protocol !== "https:") return [];
	} catch { return []; }
	return [{
		title: typeof title === "string" && title ? title : url,
		url,
		snippet: typeof snippet === "string" ? snippet.replace(/\s+/g, " ").trim().slice(0, 500) : "",
	}];
}

/** The engine's key (env-or-file; env wins) — undefined when absent. */
function engineKey(id: SearchEngineId): string | undefined {
	const envVar = SEARCH_ENGINES.find((e) => e.id === id)?.envVar;
	return envVar ? keyValue(envVar) : undefined;
}

/** Every keyed engine's live key, read fresh (the resolver's input). */
function engineKeys(): Partial<Record<SearchEngineId, string>> {
	const keys: Partial<Record<SearchEngineId, string>> = {};
	for (const { id, kind } of SEARCH_ENGINES) {
		if (kind !== "key") continue;
		const key = engineKey(id);
		if (key) keys[id] = key;
	}
	return keys;
}

/** The SearXNG base URL: settings record first, SEARXNG_BASE_URL env as
 *  the fallback (Theodore's behavior). Undefined when neither is set. */
function searxngBaseUrl(): string | undefined {
	const fromSettings = effectiveSettings().agent.search?.searxngBaseUrl?.trim();
	if (fromSettings) return fromSettings;
	return keyValue("SEARXNG_BASE_URL")?.trim() || undefined;
}

/** One live engine in the fallback chain, with what its adapter needs. */
export interface LiveSearchEngine {
	id: SearchEngineId;
	/** The key for keyed engines (and the optional Exa upgrade key). */
	key?: string;
	/** The SearXNG base URL for the baseUrl engine. */
	baseUrl?: string;
}

/** The resolver's input: the settings record's activation order plus the
 *  live configuration, all read fresh by the callers. */
export interface SearchResolutionInput {
	order: readonly SearchEngineId[];
	keys: Partial<Record<SearchEngineId, string | undefined>>;
	exaEnabled: boolean;
	searxngBaseUrl?: string;
}

/** Is this engine configured (live) given the input? */
function engineLive(id: SearchEngineId, input: SearchResolutionInput): LiveSearchEngine | null {
	switch (id) {
		case "exa":
			return input.exaEnabled ? { id, key: input.keys.exa } : null;
		case "searxng":
			return input.searxngBaseUrl ? { id, baseUrl: input.searxngBaseUrl } : null;
		default:
			return input.keys[id] ? { id, key: input.keys[id] } : null;
	}
}

/** The live fallback chain, PURE from the given input (testable): engines
 *  in activation order, skipping unconfigured ones. Engines configured
 *  but absent from `order` (e.g. a key set via env before the UI ever
 *  recorded an order) append in catalog order, so a pre-existing setup
 *  keeps working until the user reorders. Never throws. */
export function liveSearchChain(input: SearchResolutionInput): LiveSearchEngine[] {
	const chain: LiveSearchEngine[] = [];
	const seen = new Set<SearchEngineId>();
	for (const id of input.order) {
		if (seen.has(id)) continue;
		seen.add(id);
		const live = engineLive(id, input);
		if (live) chain.push(live);
	}
	for (const { id } of SEARCH_ENGINES) {
		if (seen.has(id)) continue;
		const live = engineLive(id, input);
		if (live) chain.push(live);
	}
	return chain;
}

/** The live search state (the honest availability signal): reads the
 *  settings record + the auth store fresh each call, so a key saved
 *  mid-session activates on the next check (no restart). */
export function searchStatus(): SearchStatus {
	const chain = liveSearchChain({
		order: effectiveSettings().agent.search?.order ?? [],
		keys: engineKeys(),
		exaEnabled: effectiveSettings().agent.search?.exaEnabled === true,
		searxngBaseUrl: searxngBaseUrl(),
	});
	if (chain.length === 0) {
		return {
			available: false,
			engine: null,
			reason: "no search engine configured — activate Exa or add a search provider in Settings → Providers → Search",
		};
	}
	const main = chain[0]!;
	return {
		available: true,
		engine: main.id,
		reason: chain.length > 1
			? `search engine: ${main.id} (main), ${chain[1]!.id} (backup)`
			: `search engine: ${main.id} (main)`,
	};
}

/** Search status only — research itself remains available without a key. */
export function searchAvailable(): boolean {
	return searchStatus().available;
}

/** Build one engine's adapter from its live spec. */
function adapterFor(live: LiveSearchEngine): SearchProvider {
	switch (live.id) {
		case "exa":
			return exaProvider(live.key);
		case "searxng":
			return searxngProvider(live.baseUrl ?? "");
		case "tavily":
			return tavilyProvider(live.key ?? "");
		case "brave":
			return braveProvider(live.key ?? "");
		case "firecrawl":
			return firecrawlProvider(live.key ?? "");
		case "ollama":
			return ollamaProvider(live.key ?? "");
		case "deepseek-search":
			return deepseekSearchProvider(live.key ?? "");
	}
}

/** The LIVE fallback chain, or null when unavailable. Composed fresh each
 *  call — the tool layer (Teacher stream) calls this once per search, so
 *  key rotations take effect immediately. Tries engines in order; a
 *  failure falls through to the next. An empty result set is a success
 *  (returned as-is, no fallback). The provider's id is the main engine's. */
export function searchProvider(): SearchProvider | null {
	const chain = liveSearchChain({
		order: effectiveSettings().agent.search?.order ?? [],
		keys: engineKeys(),
		exaEnabled: effectiveSettings().agent.search?.exaEnabled === true,
		searxngBaseUrl: searxngBaseUrl(),
	});
	if (chain.length === 0) return null;
	const adapters = chain.map(adapterFor);
	return {
		id: adapters[0]!.id,
		async search(query: string, count: number, signal?: AbortSignal): Promise<SearchHit[]> {
			let lastError: unknown;
			for (const adapter of adapters) {
				try {
					return await adapter.search(query, count, signal);
				} catch (err) {
					lastError = err;
					if (signal?.aborted) throw err;
				}
			}
			throw lastError instanceof Error ? lastError : new Error("search failed");
		},
	};
}
