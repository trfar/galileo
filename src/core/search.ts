/**
 * The search-provider port (search port + model slots wave, 2026-09-20).
 *
 * Search engines are pluggable behind ONE seam: the settings record keeps an
 * ordered list of configured engines (agent.search.order — activation order:
 * the first entry is the main engine, the second the backup, the rest are
 * further fallbacks), keys live in the auth store (the curated key catalog),
 * and the server composes a fallback chain over the live adapters.
 *
 * Owner decisions baked here (revised 2026-12-27):
 *  - No default engine and no fixed preference order: an engine is live iff
 *    it is configured (key present, Exa activated, or SearXNG base URL set).
 *    Order comes from activation, not from this table.
 *  - Fallback on error: the live adapter chain tries engines in order; a
 *    failure (network, HTTP, invalid response) falls through to the next.
 *    An empty result set is a success, never a fallback trigger.
 *  - Exa is keyless via the hosted MCP server (optional EXA_API_KEY lifts
 *    its free rate limits); SearXNG is a self-hosted base URL. Both are
 *    configured in the settings record, not the key catalog.
 *
 * Pure types, the engine table + protocol docs only (browser-safe, no node
 * imports): the adapters are server-side (src/server/search.ts) and arrive
 * as injected dependencies — the agent-layer tool depends on THIS port only.
 */

/** One search result row — the shape every adapter must produce (the
 *  researcher's tool contract; same fields the old Google adapter emitted). */
export interface SearchHit {
	title: string;
	url: string;
	snippet: string;
}

/** How an engine becomes live. `key` engines need a key in the auth store;
 *  `keyless` engines (Exa) need an explicit activation flag (their env var,
 *  when set, is an optional upgrade); `baseUrl` engines (SearXNG) need a
 *  base URL in the settings record or the env var. */
export type SearchEngineKind = "key" | "keyless" | "baseUrl";

/** Search engines in catalog order (the seeding order for a fresh settings
 *  record and the Add-provider dropdown — NOT a preference order; the
 *  settings record's activation order governs priority). */
export const SEARCH_ENGINES = [
	{ id: "exa", label: "Exa", envVar: "EXA_API_KEY", kind: "keyless" },
	{ id: "searxng", label: "SearXNG", envVar: "SEARXNG_BASE_URL", kind: "baseUrl" },
	{ id: "tavily", label: "Tavily", envVar: "TAVILY_API_KEY", kind: "key" },
	{ id: "brave", label: "Brave", envVar: "BRAVE_API_KEY", kind: "key" },
	{ id: "firecrawl", label: "Firecrawl", envVar: "FIRECRAWL_API_KEY", kind: "key" },
	{ id: "ollama", label: "Ollama", envVar: "OLLAMA_API_KEY", kind: "key" },
	{ id: "deepseek-search", label: "DeepSeek Search", envVar: "DEEPSEEK_SEARCH_API_KEY", kind: "key" },
] as const;

export type SearchEngineId = (typeof SEARCH_ENGINES)[number]["id"];

/** The read/write guards' membership check (settings record + PUT body). */
export function isSearchEngineId(value: unknown): value is SearchEngineId {
	return SEARCH_ENGINES.some((engine) => engine.id === value);
}

/** A live search engine: an id (for status/labels) + one operation. The
 *  adapters own their wire protocol (fetch, timeouts, error mapping) —
 *  callers see only this. Adapters can use the tool's signal to cancel
 *  transport work. `search` throws on failure; the tool catches and reports. */
export interface SearchProvider {
	id: SearchEngineId;
	search(query: string, count: number, signal?: AbortSignal): Promise<SearchHit[]>;
}

/** Why search is (un)available — the honest status the UI and the tool
 *  layer explain from. `engine` is the ACTIVE engine when live. */
export interface SearchStatus {
	available: boolean;
	/** The active engine (null when unavailable). */
	engine: SearchEngineId | null;
	/** The one-line reason for the state (status text for the UI). */
	reason: string;
}
