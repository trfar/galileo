import * as fs from "node:fs";
import * as path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { LEDGER_FILES, PATHS } from "../../config.ts";
import { metaSet } from "./db.ts";

/** One-time import of the pre-SQLite JSON/JSONL stores into the default
 * user. Originals are left on disk (backup); the meta flag makes this
 * run exactly once per data dir. */
export function importLegacyStores(db: DatabaseSync): void {
	const userId = "local";
	const readJson = (file: string): unknown => {
		try { return JSON.parse(fs.readFileSync(file, "utf-8")); } catch { return undefined; }
	};
	const readJsonl = (file: string): unknown[] => {
		try {
			return fs.readFileSync(file, "utf-8").split("\n").filter(Boolean).flatMap((line) => {
				try { return [JSON.parse(line)]; } catch { return []; }
			});
		} catch { return []; }
	};

	db.exec("BEGIN");
	try {
		// Chats: one JSON file per chat.
		if (fs.existsSync(PATHS.chats)) {
			for (const file of fs.readdirSync(PATHS.chats).filter((name) => name.endsWith(".json"))) {
				const record = readJson(path.join(PATHS.chats, file)) as Record<string, unknown> | undefined;
				if (!record || typeof record.id !== "string" || typeof record.title !== "string") continue;
				db.prepare(
					"INSERT INTO chats (id, user_id, kind, title, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
				).run(record.id, userId, typeof record.kind === "string" ? record.kind : null, record.title,
					typeof record.createdAt === "string" ? record.createdAt : new Date().toISOString(),
					typeof record.updatedAt === "string" ? record.updatedAt : new Date().toISOString(),
					JSON.stringify(record));
			}
		}
		// Settings: one JSON file.
		const settings = readJson(path.join(PATHS.data, "settings.json"));
		if (settings !== undefined) {
			db.prepare("INSERT INTO settings (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO NOTHING")
				.run(userId, JSON.stringify(settings), new Date().toISOString());
		}
		// Graph ledgers: append-order lines.
		for (const [table, file] of [["graph_nodes", LEDGER_FILES.nodes], ["graph_chains", LEDGER_FILES.chains], ["graph_sessions", LEDGER_FILES.sessions], ["coverage", LEDGER_FILES.coverage]] as const) {
			for (const row of readJsonl(file)) {
				db.prepare(`INSERT INTO ${table} (user_id, data) VALUES (?, ?)`).run(userId, JSON.stringify(row));
			}
		}
		// Graph JSON maps.
		const sources = readJson(path.join(PATHS.graph, "sources.json")) as Record<string, unknown> | undefined;
		if (sources && typeof sources === "object") {
			for (const [id, value] of Object.entries(sources)) {
				db.prepare("INSERT INTO graph_sources (user_id, id, data) VALUES (?, ?, ?) ON CONFLICT(user_id, id) DO NOTHING").run(userId, id, JSON.stringify(value));
			}
		}
		const positions = readJson(path.join(PATHS.graph, "positions.json"));
		if (positions !== undefined) {
			db.prepare("INSERT INTO graph_positions (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO NOTHING")
				.run(userId, JSON.stringify(positions), new Date().toISOString());
		}
		const renderSettings = readJson(path.join(PATHS.graph, "render-settings.json"));
		if (renderSettings !== undefined) {
			db.prepare("INSERT INTO graph_render_settings (user_id, data) VALUES (?, ?) ON CONFLICT(user_id) DO NOTHING").run(userId, JSON.stringify(renderSettings));
		}
		const organization = readJson(path.join(PATHS.graph, "source-organization.json"));
		if (organization !== undefined) {
			db.prepare("INSERT INTO source_organization (user_id, data) VALUES (?, ?) ON CONFLICT(user_id) DO NOTHING").run(userId, JSON.stringify(organization));
		}
		// Jobs.
		const jobsDir = path.join(PATHS.data, "jobs");
		if (fs.existsSync(jobsDir)) {
			for (const file of fs.readdirSync(jobsDir).filter((name) => name.endsWith(".json"))) {
				const job = readJson(path.join(jobsDir, file)) as Record<string, unknown> | undefined;
				if (!job || typeof job.id !== "string" || typeof job.chatId !== "string") continue;
				db.prepare(
					"INSERT INTO jobs (id, user_id, chat_id, tool_call_id, kind, status, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
				).run(job.id, userId, job.chatId, typeof job.toolCallId === "string" ? job.toolCallId : "", typeof job.kind === "string" ? job.kind : "research",
					typeof job.status === "string" ? job.status : "running",
					typeof job.createdAt === "string" ? job.createdAt : new Date().toISOString(),
					typeof job.updatedAt === "string" ? job.updatedAt : new Date().toISOString(),
					JSON.stringify(job));
			}
		}
		// Themes.
		const themesDir = path.join(PATHS.data, "themes");
		if (fs.existsSync(themesDir)) {
			for (const file of fs.readdirSync(themesDir).filter((name) => name.endsWith(".json"))) {
				const theme = readJson(path.join(themesDir, file)) as Record<string, unknown> | undefined;
				if (!theme || typeof theme.id !== "string") continue;
				db.prepare("INSERT INTO themes (user_id, id, data) VALUES (?, ?, ?) ON CONFLICT(user_id, id) DO NOTHING").run(userId, theme.id, JSON.stringify(theme));
			}
		}
		db.exec("COMMIT");
	} catch (error) {
		db.exec("ROLLBACK");
		throw error;
	}
	metaSet("legacy_import_v1", new Date().toISOString());
}