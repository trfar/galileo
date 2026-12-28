import { DatabaseSync } from "node:sqlite";
import * as fs from "node:fs";
import * as path from "node:path";
import { AUTH_FILE, PATHS } from "../../config.ts";
import { importLegacyStores } from "./import-legacy.ts";

let db: DatabaseSync | null = null;
let dbPath: string | null = null;

export function databasePath(): string {
	return path.join(PATHS.data, "galileo.db");
}

const MIGRATIONS: string[] = [
	`CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)`,
	`CREATE TABLE IF NOT EXISTS users (
		id TEXT PRIMARY KEY,
		username TEXT NOT NULL UNIQUE COLLATE NOCASE,
		password_hash TEXT,
		role TEXT NOT NULL DEFAULT 'user',
		created_at TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS sessions (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		created_at TEXT NOT NULL,
		expires_at TEXT NOT NULL,
		last_seen_at TEXT NOT NULL,
		remember INTEGER NOT NULL DEFAULT 0
	)`,
	`CREATE TABLE IF NOT EXISTS login_attempts (
		key TEXT PRIMARY KEY,
		failures INTEGER NOT NULL DEFAULT 0,
		first_failure_at TEXT NOT NULL,
		last_failure_at TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS settings (
		user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
		data TEXT NOT NULL,
		updated_at TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS chats (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		kind TEXT,
		title TEXT NOT NULL,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL,
		data TEXT NOT NULL
	)`,
	`CREATE INDEX IF NOT EXISTS chats_user_updated ON chats(user_id, updated_at DESC)`,
	`CREATE TABLE IF NOT EXISTS jobs (
		id TEXT PRIMARY KEY,
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		chat_id TEXT NOT NULL,
		tool_call_id TEXT NOT NULL,
		kind TEXT NOT NULL,
		status TEXT NOT NULL,
		created_at TEXT NOT NULL,
		updated_at TEXT NOT NULL,
		data TEXT NOT NULL
	)`,
	`CREATE INDEX IF NOT EXISTS jobs_chat ON jobs(chat_id)`,
	`CREATE INDEX IF NOT EXISTS jobs_tool_call ON jobs(user_id, tool_call_id)`,
	`CREATE TABLE IF NOT EXISTS graph_nodes (
		seq INTEGER PRIMARY KEY AUTOINCREMENT,
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		data TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS graph_chains (
		seq INTEGER PRIMARY KEY AUTOINCREMENT,
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		data TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS graph_sessions (
		seq INTEGER PRIMARY KEY AUTOINCREMENT,
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		data TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS coverage (
		seq INTEGER PRIMARY KEY AUTOINCREMENT,
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		data TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS graph_sources (
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		id TEXT NOT NULL,
		data TEXT NOT NULL,
		PRIMARY KEY (user_id, id)
	)`,
	`CREATE TABLE IF NOT EXISTS graph_positions (
		user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
		data TEXT NOT NULL,
		updated_at TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS graph_render_settings (
		user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
		data TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS source_organization (
		user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
		data TEXT NOT NULL
	)`,
	`CREATE TABLE IF NOT EXISTS themes (
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		id TEXT NOT NULL,
		data TEXT NOT NULL,
		PRIMARY KEY (user_id, id)
	)`,
	// Per-user provider/search/STT keys (keyed by env-var name, plaintext —
	// same trust level as chats/settings in this DB). Reserved names ride
	// as rows too: the custom-endpoint binding/key and the custom-STT
	// credential, JSON-encoded. Env-provided values are NOT stored here;
	// they are a server-level fallback consulted at read time.
	`CREATE TABLE IF NOT EXISTS user_keys (
		user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
		name TEXT NOT NULL,
		value TEXT NOT NULL,
		updated_at TEXT NOT NULL,
		PRIMARY KEY (user_id, name)
	)`,
];

export function getDb(): DatabaseSync {
	if (db) return db;
	fs.mkdirSync(PATHS.data, { recursive: true });
	dbPath = databasePath();
	db = new DatabaseSync(dbPath);
	db.exec("PRAGMA journal_mode = WAL");
	db.exec("PRAGMA foreign_keys = ON");
	db.exec("PRAGMA busy_timeout = 5000");
	for (const migration of MIGRATIONS) db.exec(migration);
	ensureDefaultUser();
	importLegacyOnce();
	try { importLegacyAuthKeysOnce(); } catch (error) {
		console.error("[db] auth.json key migration failed; will retry on next boot:", error);
	}
	return db;
}

/** Test/CLI escape hatch: close and forget the singleton. */
export function closeDb(): void {
	if (db) {
		db.close();
		db = null;
		dbPath = null;
	}
}

export function metaGet(key: string): string | null {
	const row = getDb().prepare("SELECT value FROM meta WHERE key = ?").get(key) as { value?: string } | undefined;
	return row?.value ?? null;
}

export function metaSet(key: string, value: string): void {
	getDb().prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run(key, value);
}

export function ensureDefaultUser(): void {
	getDb().prepare(
		"INSERT INTO users (id, username, password_hash, role, created_at) VALUES (?, ?, NULL, 'user', ?) ON CONFLICT(id) DO NOTHING",
	).run("local", "local", new Date().toISOString());
}

function importLegacyOnce(): void {
	if (metaGet("legacy_import_v1")) return;
	try {
		importLegacyStores(getDb());
	} catch (error) {
		console.error("[db] legacy import failed; will retry on next boot:", error);
	}
}

/**
 * One-time migration of the pre-per-user auth.json into user_keys, owned by
 * the first admin. Idempotent via the `user_keys_import_v1` meta flag and
 * deferred (flag unset) until an admin exists, so a fresh install that
 * creates its admin on first login migrates on the next boot — or
 * immediately via the createFirstAdmin hook. An absent auth.json counts
 * as "nothing to migrate" and stamps the flag. Corrupt files are left
 * untouched and retried on a later boot.
 */
export function importLegacyAuthKeysOnce(): void {
	if (metaGet("user_keys_import_v1")) return;
	let raw: Record<string, unknown>;
	try {
		raw = JSON.parse(fs.readFileSync(/* turbopackIgnore: true */ AUTH_FILE, "utf8")) as Record<string, unknown>;
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") { metaSet("user_keys_import_v1", "1"); return; }
		return; // unreadable or corrupt: retry on a later boot, never overwrite
	}
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return;
	const admin = getDb().prepare(
		"SELECT id FROM users WHERE role = 'admin' AND password_hash IS NOT NULL ORDER BY created_at LIMIT 1",
	).get() as { id?: string } | undefined;
	if (!admin?.id) return; // no admin yet: defer
	const db = getDb();
	const now = new Date().toISOString();
	db.exec("BEGIN IMMEDIATE");
	try {
		const insert = db.prepare(
			"INSERT INTO user_keys (user_id, name, value, updated_at) VALUES (?, ?, ?, ?) ON CONFLICT(user_id, name) DO NOTHING",
		);
		for (const [name, value] of Object.entries(raw)) {
			if (typeof value === "string") insert.run(admin.id, name, value, now);
			else if (value && typeof value === "object") insert.run(admin.id, name, JSON.stringify(value), now);
		}
		db.prepare("INSERT INTO meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value").run("user_keys_import_v1", "1");
		db.exec("COMMIT");
	} catch (error) {
		db.exec("ROLLBACK");
		throw error;
	}
}