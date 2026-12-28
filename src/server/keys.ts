/**
 * The per-user key manager behind GET/PUT/DELETE /api/keys.
 *
 * Keys live in the `user_keys` table, owned by the session user, and are
 * resolved per request (AsyncLocalStorage): one user's keys are never
 * visible to, or usable by, another. The browser only ever sees masked
 * statuses — plaintext never leaves the server.
 *
 * ENV FALLBACK (server-operator level): a value present in the server's
 * own environment (OPENAI_API_KEY in the launch env, etc.) is used when
 * the requesting user has no saved key for that name — so an operator
 * can serve a shared default while users add their own concurrently.
 * Env values are HIDDEN: they never appear in GET /api/keys, and saving
 * a personal key shadows the fallback for that user only.
 *
 * GALILEO_IGNORE_ENV_KEYS=1 disables the env fallback app-wide (the
 * fresh-user simulation: only saved keys count).
 *
 * No process.env reflection any more: dispatch resolves keys per
 * request through the injected resolver (see the bottom of this file),
 * so two users can hold different keys for the same provider at once.
 */

import {
	AUTH_KEYS,
	AUTH_PROVIDER_KEYS,
	CUSTOM_PROVIDER,
	type AuthKeyStatus,
	genericProviderKeyGuard,
	isKnownAuthKey,
	isProviderEnvVar,
	maskKey,
	validateKeyShape,
} from "../core/auth-keys.ts";
import { authStore } from "../store/auth.ts";
import { isSubscriptionProvider, subscriptionConnected } from "../agent/subscription-connections.ts";
import { customProviderRuntime, resolveCustomProvider } from "./custom-provider.ts";
import { CUSTOM_AUTH_BINDING } from "../core/custom-provider-auth.ts";
import { currentRequestUserId } from "./request-context.ts";
import { configureCustomProviderResolver, configureKeyResolver } from "../agent/models.ts";

/** Ordinary writable key names. Custom auth writes must use the atomic
 * endpoint-binding seam, never the generic single-key API. */
export function isWritableAuthKey(id: string): boolean {
	return id !== CUSTOM_AUTH_BINDING && id !== CUSTOM_PROVIDER.envVar && (isKnownAuthKey(id) || isProviderEnvVar(id));
}

/** The settings page's provider dropdown: every pi-ai provider that takes
 *  a plain key ({id, envVar, label}). Sorted by id for a stable payload. */
export function providerKeyList() {
	return [...AUTH_PROVIDER_KEYS].sort((a, b) => a.id.localeCompare(b.id));
}

/** The fresh-user switch: env keys are invisible app-wide — only saved
 *  keys count. Read live per call (the launcher exports it before boot). */
export function envKeysIgnored(): boolean {
	return process.env.GALILEO_IGNORE_ENV_KEYS === "1";
}

/** The requesting user's saved rows ({} outside a request/turn context —
 *  background paths fall back to env only, never to another user's rows). */
function savedVars(): Record<string, string> {
	const userId = currentRequestUserId();
	return userId ? authStore.authVars(userId) : {};
}

/** Reserved rows that are never ordinary key inventory. */
function isReservedRow(name: string): boolean {
	return name === CUSTOM_AUTH_BINDING || name === CUSTOM_PROVIDER.envVar || name === "GALILEO_CUSTOM_STT_AUTH";
}

/**
 * The pure status projection — exported for tests. `fileVars` is the
 * requesting user's own rows only; env values never enter this view.
 */
export function resolveKeyStatuses(fileVars: Record<string, string>): AuthKeyStatus[] {
	const ids = new Set<string>([...AUTH_KEYS.map((k) => k.id), ...Object.keys(fileVars).filter((name) => !isReservedRow(name))]);
	const rows: AuthKeyStatus[] = [];
	for (const id of ids) {
		const fileValue = fileVars[id];
		rows.push({
			id,
			info: AUTH_KEYS.find((k) => k.id === id) ?? null,
			present: fileValue !== undefined,
			masked: fileValue !== undefined ? (id === CUSTOM_PROVIDER.envVar ? "••••" : `${maskKey(fileValue)} (${fileValue.trim().length} chars)`) : null,
			source: fileValue !== undefined ? "file" : "none",
			shadowedByEnv: false,
		});
	}
	return rows;
}

/** The GET view: the requesting user's curated keys + their saved rows.
 * Env-provided fallback keys are deliberately absent. */
export function keyStatuses(): AuthKeyStatus[] {
	return resolveKeyStatuses(savedVars());
}

/** The live value for one var: the user's saved key first, then the
 *  hidden env fallback (unless the fresh-user switch disables it). */
export function keyValue(id: string): string | undefined {
	if (id === CUSTOM_AUTH_BINDING) return undefined;
	const userId = currentRequestUserId();
	const saved = userId ? authStore.authVars(userId)[id] : undefined;
	if (saved !== undefined) return saved;
	if (envKeysIgnored()) return undefined;
	return process.env[id];
}

/** The key-presence truth for one model provider: would this provider's
 *  key be present at request time for the requesting user? Reads through
 *  keyValue (saved key, else env fallback), so a fallback counts as
 *  present. Providers absent from AUTH_PROVIDER_KEYS take no key at all:
 *  nothing to gate, present by definition. */
export function providerKeyPresent(provider: string): boolean {
	if (provider === CUSTOM_PROVIDER.id) return customProviderRuntime() !== null;
	if (isSubscriptionProvider(provider)) return subscriptionConnected(provider);
	const info = AUTH_PROVIDER_KEYS.find((p) => p.id === provider);
	return !info || keyValue(info.envVar) !== undefined || (info.legacyEnvVar !== undefined && keyValue(info.legacyEnvVar) !== undefined);
}

/** Save one key (PUT). Shape gate first (bad pastes are 400s, never
 *  stored), then the per-user row. Takes effect immediately — dispatch
 *  resolves keys per request, so no reflection or restart is needed. */
export function saveKey(id: string, value: string): { ok: true; status: AuthKeyStatus } | { ok: false; error: string } {
	if (id === CUSTOM_PROVIDER.envVar || id === CUSTOM_AUTH_BINDING) return { ok: false, error: "Use the custom endpoint editor" };
	const shape = isProviderEnvVar(id) ? genericProviderKeyGuard(id, value) : validateKeyShape(id, value);
	if (!shape.ok) return { ok: false, error: shape.error };
	authStore.setAuthVar(id, value.trim());
	return { ok: true, status: keyStatuses().find((s) => s.id === id)! };
}

/** Remove one key (DELETE): the user's row goes; the env fallback, if
 *  any, remains in effect for that user. Idempotent. */
export function deleteKey(id: string): AuthKeyStatus {
	if (id === CUSTOM_PROVIDER.envVar || id === CUSTOM_AUTH_BINDING) throw new Error("Use the custom endpoint editor");
	authStore.deleteAuthVar(id);
	return keyStatuses().find((s) => s.id === id)!;
}

/** The dispatch resolver: the requesting user's key for a plain-key
 *  provider (saved, else env fallback), or undefined for providers
 *  that take no plain key (native auth resolves itself). */
export function resolveDispatchKey(provider: string): string | undefined {
	const info = AUTH_PROVIDER_KEYS.find((p) => p.id === provider);
	if (!info) return undefined;
	return keyValue(info.envVar) ?? (info.legacyEnvVar ? keyValue(info.legacyEnvVar) : undefined);
}

// Wire the server-side resolvers into the agent layer (configuration IO
// is injected; the agent never imports stores). Idempotent assignments.
configureKeyResolver(resolveDispatchKey);
configureCustomProviderResolver(resolveCustomProvider);
