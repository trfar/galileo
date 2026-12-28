/**
 * Settings persistence — the SQLite adapter (one row per user in the
 * `settings` table, `data` = the sanitized delta record as JSON).
 * Non-secret product preferences only; secrets stay in the per-user
 * `user_keys` table (and the hidden env fallback).
 *
 * Sanitization discipline is unchanged from the file adapter: everything
 * read is sanitized (core/settings.ts) before it reaches a caller, and
 * everything written is sanitized here again.
 */

import { currentUserId } from "../server/request-context.ts";
import { getDb } from "./db.ts";
import { sanitizeUserSettings, type UserSettings } from "../core/settings.ts";
import type { SettingsStore } from "../core/ports.ts";
import { isDictationEngineId } from "../core/dictation.ts";
import { parseFileAccessSettings, type FileAccessSettingsResult } from "../core/file-access.ts";

const FILE_ACCESS_ERROR = "File-access configuration cannot be read reliably. Learner-file access is blocked. Repair File access in Settings → Agent → Tools.";

function rawSettings(userId: string): unknown {
	const row = getDb().prepare("SELECT data FROM settings WHERE user_id = ?").get(userId) as { data?: string } | undefined;
	if (!row?.data) return undefined;
	try { return JSON.parse(row.data); } catch { return undefined; }
}

function fileAccessFromRecord(raw: unknown): FileAccessSettingsResult {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: FILE_ACCESS_ERROR };
	const agent = (raw as Record<string, unknown>).agent;
	if (agent === undefined) return { ok: true, settings: { restricted: false, folders: [] } };
	if (!agent || typeof agent !== "object" || Array.isArray(agent)) return { ok: false, error: FILE_ACCESS_ERROR };
	const value = (agent as Record<string, unknown>).fileAccess;
	if (value === undefined) return { ok: true, settings: { restricted: false, folders: [] } };
	const parsed = parseFileAccessSettings(value);
	if (!parsed.ok || parsed.settings.folders.some((folder) => folder !== "~" && !folder.startsWith("~/") && !folder.startsWith("/") && !/^[A-Za-z]:[\\/]/.test(folder))) {
		return { ok: false, error: FILE_ACCESS_ERROR };
	}
	return parsed;
}

export function readFileAccessSettings(): FileAccessSettingsResult {
	const raw = rawSettings(currentUserId());
	if (raw === undefined) return { ok: true, settings: { restricted: false, folders: [] } };
	return fileAccessFromRecord(raw);
}

/** Validate the unsanitized routing choice: a genuinely absent engine is
 * eligible for the legacy Deepgram default; a malformed explicit choice
 * must never be silently converted to that default. */
function dictationRoutingValid(raw: unknown): boolean {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
	const dictation = (raw as Record<string, unknown>).dictation;
	if (dictation === undefined) return true;
	if (!dictation || typeof dictation !== "object" || Array.isArray(dictation)) return false;
	const engine = (dictation as Record<string, unknown>).engine;
	return engine === undefined || isDictationEngineId(engine);
}

/** One snapshot. Keep the ordinary settings API's sanitized defaults,
 * but report whether the raw engine choice can safely determine audio routing. */
export function readSettingsSnapshot(): { settings: UserSettings | null; dictationRoutingValid: boolean } {
	const parsed = rawSettings(currentUserId());
	if (parsed === undefined) return { settings: null, dictationRoutingValid: true };
	const record = sanitizeUserSettings(parsed);
	if (!record) return { settings: null, dictationRoutingValid: false };
	if (!fileAccessFromRecord(parsed).ok) {
		record.agent = { ...record.agent, fileAccess: { restricted: true, folders: [] } };
	}
	return { settings: record, dictationRoutingValid: dictationRoutingValid(parsed) };
}

/** The persisted record, retaining its historical null/default semantics. */
export function readSettings(): UserSettings | null {
	return readSettingsSnapshot().settings;
}

type SettingsCommitObserver = (settings: UserSettings) => void;
const observerHost = globalThis as typeof globalThis & { __galileoSettingsCommitObservers?: Set<SettingsCommitObserver> };
const commitObservers = observerHost.__galileoSettingsCommitObservers ??= new Set<SettingsCommitObserver>();

/** Internal, live-only observers. Notify after the durable write but before
 * returning to the route; callbacks may latch a revocation, not run plugin code. */
export function observeSettingsCommits(observer: SettingsCommitObserver): () => void {
	commitObservers.add(observer);
	return () => { commitObservers.delete(observer); };
}

/** Persist the record (sanitized). Returns what was written. */
export function writeSettings(raw: unknown): UserSettings {
	const settings = sanitizeUserSettings(raw);
	if (!settings) throw new Error("settings record must be a JSON object");
	if (!readFileAccessSettings().ok && settings.agent?.fileAccess === undefined) {
		settings.agent = { ...settings.agent, fileAccess: { restricted: true, folders: [] } };
	}
	getDb().prepare(
		"INSERT INTO settings (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at",
	).run(currentUserId(), JSON.stringify(settings), new Date().toISOString());
	for (const observer of commitObservers) {
		try { observer(settings); } catch { /* Do not misreport an already-committed write. */ }
	}
	return settings;
}

/** The typed adapter (core/ports.ts SettingsStore), for the composition root. */
export const settingsStore: SettingsStore = {
	readSettings,
	writeSettings,
};