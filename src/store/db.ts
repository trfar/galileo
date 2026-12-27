import { DatabaseSync } from "node:sqlite";
import * as fs from "node:fs";
import * as path from "node:path";
import { PATHS } from "../../config.ts";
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