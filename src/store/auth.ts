/**
 * The per-user key store: rows in the `user_keys` table, keyed by the
 * session user (AsyncLocalStorage via currentUserId(), the same seam as
 * settings/chats). Ordinary provider/search/STT keys are plain rows
 * named by env var; the reserved endpoint-bound credentials ride as
 * rows too — the custom-endpoint binding (JSON), the custom-endpoint
 * key, and the custom-STT credential (JSON) — so no secret lives in a
 * file any more. Env-provided values are never stored here; the server
 * layer consults process.env as a hidden shared fallback at read time.
 *
 * Reads never throw for a missing user ({} = "no keys yet"); writes
 * are single statements or one transaction, never a read-modify-write
 * of a shared file. Deleting a user cascades their keys.
 */

import { CUSTOM_PROVIDER } from "../core/auth-keys.ts";
import { CUSTOM_AUTH_BINDING, parseCustomAuthBinding, type CustomAuthBinding } from "../core/custom-provider-auth.ts";
import type { AuthStore } from "../core/ports.ts";
import { currentUserId } from "../server/request-context.ts";
import { getDb } from "./db.ts";

/** Custom transcription credentials are private to their one API base URL.
 * Never project the record into the ordinary key inventory. */
const CUSTOM_STT_AUTH = "GALILEO_CUSTOM_STT_AUTH";
export interface CustomSttAuth { baseUrl: string; key: string }

/** Kept for handler compatibility; the DB store has no file-failure mode
 * to report, but a storage error still surfaces as a 500 through it. */
export class AuthStorageError extends Error {
	constructor(readonly code?: string) { super("Authorization storage unavailable"); }
}

function userKeys(userId: string): Record<string, string> {
	const rows = getDb().prepare("SELECT name, value FROM user_keys WHERE user_id = ?").all(userId) as { name: string; value: string }[];
	return Object.fromEntries(rows.map((row) => [row.name, row.value]));
}

function setUserKey(userId: string, name: string, value: string): void {
	getDb().prepare(
		"INSERT INTO user_keys (user_id, name, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, name) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at",
	).run(userId, name, value, new Date().toISOString());
}

function deleteUserKey(userId: string, name: string): void {
	getDb().prepare("DELETE FROM user_keys WHERE user_id = ? AND name = ?").run(userId, name);
}

export const authStore: AuthStore = {
	authVars(userId: string = currentUserId()) {
		return userKeys(userId);
	},
	setAuthVar(name: string, value: string, userId: string = currentUserId()) {
		assertOrdinaryVar(name);
		setUserKey(userId, name, value);
	},
	deleteAuthVar(name: string, userId: string = currentUserId()) {
		assertOrdinaryVar(name);
		deleteUserKey(userId, name);
	},
};

function assertOrdinaryVar(name: string): void {
	if (name === CUSTOM_AUTH_BINDING || name === CUSTOM_PROVIDER.envVar || name === CUSTOM_STT_AUTH) throw new Error("Use the custom endpoint editor");
}

/** Custom reads validate the reserved credential pair. */
function readCustomRows(userId: string): { binding: CustomAuthBinding | undefined; fileKey: string | undefined } {
	const map = userKeys(userId);
	const rawBinding = map[CUSTOM_AUTH_BINDING];
	if (rawBinding !== undefined && !parseCustomAuthBinding(rawBinding)) throw new Error("Invalid custom authorization record");
	return { binding: parseCustomAuthBinding(rawBinding), fileKey: map[CUSTOM_PROVIDER.envVar] };
}

export function readCustomAuth(userId: string = currentUserId()) {
	const { binding, fileKey } = readCustomRows(userId);
	return { binding, fileKey: () => fileKey };
}

/** Replace just the custom pair in ONE transaction. */
export function writeCustomAuth(binding: CustomAuthBinding | undefined, fileKey: string | undefined, userId: string = currentUserId()): void {
	if (binding && !parseCustomAuthBinding(JSON.stringify(binding))) throw new Error("Invalid custom authorization record");
	const db = getDb();
	db.exec("BEGIN IMMEDIATE");
	try {
		if (binding === undefined) db.prepare("DELETE FROM user_keys WHERE user_id = ? AND name = ?").run(userId, CUSTOM_AUTH_BINDING);
		else setUserKey(userId, CUSTOM_AUTH_BINDING, JSON.stringify(binding));
		if (fileKey === undefined) db.prepare("DELETE FROM user_keys WHERE user_id = ? AND name = ?").run(userId, CUSTOM_PROVIDER.envVar);
		else setUserKey(userId, CUSTOM_PROVIDER.envVar, fileKey);
		db.exec("COMMIT");
	} catch (error) {
		try { db.exec("ROLLBACK"); } catch { /* already rolled back */ }
		throw error;
	}
}

/** Read the bound credential; malformed/absent records are unusable. */
export function readCustomSttAuth(userId: string = currentUserId()): CustomSttAuth | undefined {
	try {
		const raw = userKeys(userId)[CUSTOM_STT_AUTH];
		if (!raw) return undefined;
		const parsed = JSON.parse(raw) as Record<string, unknown>;
		const { baseUrl, key } = parsed;
		if (typeof baseUrl !== "string" || typeof key !== "string" || !/^[!-~]{1,8192}$/.test(key)) return undefined;
		return { baseUrl, key };
	} catch { return undefined; }
}

export function writeCustomSttAuth(credential: CustomSttAuth | undefined, userId: string = currentUserId()): void {
	if (credential) setUserKey(userId, CUSTOM_STT_AUTH, JSON.stringify(credential));
	else deleteUserKey(userId, CUSTOM_STT_AUTH);
}
