/**
 * GraphStore — the SQLite adapter: append-only ledgers as tables
 * (graph_nodes, graph_chains, graph_sessions, in seq order per user),
 * sources/positions as JSON rows. Reads keep the strict shape guards —
 * corrupt rows are skipped, never guessed at. CHAINS ARE THE STORED
 * TRUTH; edges remain a derived view (core/graph.ts).
 */

import { currentUserId } from "../server/request-context.ts";
import { getDb } from "./db.ts";
import { assertGraphFormat, ensureGraphFormat } from "./graph-format.ts";
import type {
	GraphChain,
	GraphNode,
	ExtractionRunUsage,
	NotesSource,
	Position,
	ProvenancePoint,
	SessionCheckpoint,
} from "../core/contracts.ts";
import type { GraphStore } from "../core/ports.ts";

function isRecord(v: unknown): v is Record<string, unknown> {
	return typeof v === "object" && v !== null;
}
const isString = (v: unknown): v is string => typeof v === "string";

const isProvenancePoint = (v: unknown): v is ProvenancePoint =>
	isRecord(v) && isString(v.chatId) && isString(v.messageId);

const isGraphNode = (v: unknown): v is GraphNode =>
	isRecord(v) && isString(v.id) && isString(v.name) && isString(v.statement) &&
	Array.isArray(v.aliases) && v.aliases.every(isString) && isString(v.createdAt) &&
	Array.isArray(v.provenance) && v.provenance.every(isProvenancePoint);

const isGraphChain = (v: unknown): v is GraphChain =>
	isRecord(v) && isString(v.id) && Array.isArray(v.premises) && v.premises.length > 0 &&
	v.premises.every(isString) && isString(v.conclusion) &&
	Array.isArray(v.provenance) && v.provenance.every(isProvenancePoint) && isString(v.createdAt);

const isCheckpoint = (v: unknown): v is SessionCheckpoint =>
	isRecord(v) && isString(v.chatId) && isString(v.foldedAt);

const isNotesSource = (v: unknown): v is NotesSource =>
	isRecord(v) && isString(v.id) && isString(v.filePath) && isString(v.importedAt);

const isPosition = (v: unknown): v is Position =>
	isRecord(v) && typeof v.x === "number" && Number.isFinite(v.x) && typeof v.y === "number" && Number.isFinite(v.y);

function appendRow(table: "graph_nodes" | "graph_chains" | "graph_sessions", record: unknown): void {
	ensureGraphFormat();
	getDb().prepare(`INSERT INTO ${table} (user_id, data) VALUES (?, ?)`).run(currentUserId(), JSON.stringify(record));
}

function readRows<T>(table: "graph_nodes" | "graph_chains" | "graph_sessions", isValid: (v: unknown) => v is T): T[] {
	assertGraphFormat();
	const rows = getDb().prepare(`SELECT data FROM ${table} WHERE user_id = ? ORDER BY seq`).all(currentUserId()) as { data: string }[];
	const out: T[] = [];
	for (const row of rows) {
		try {
			const parsed: unknown = JSON.parse(row.data);
			if (isValid(parsed)) out.push(parsed);
		} catch { /* corrupt rows are skipped */ }
	}
	return out;
}

function readSourceMap(): Record<string, NotesSource> {
	assertGraphFormat();
	const rows = getDb().prepare("SELECT id, data FROM graph_sources WHERE user_id = ?").all(currentUserId()) as { id: string; data: string }[];
	const out: Record<string, NotesSource> = {};
	for (const row of rows) {
		try {
			const parsed: unknown = JSON.parse(row.data);
			if (isNotesSource(parsed)) out[row.id] = parsed;
		} catch { /* skipped */ }
	}
	return out;
}

export const graphStore: GraphStore = {
	appendNode(node: GraphNode): void {
		appendRow("graph_nodes", node);
	},
	readNodes(): GraphNode[] {
		return readRows("graph_nodes", isGraphNode);
	},
	appendChain(assertion: GraphChain): void {
		appendRow("graph_chains", assertion);
	},
	readChains(): GraphChain[] {
		return readRows("graph_chains", isGraphChain);
	},
	appendCheckpoint(checkpoint: SessionCheckpoint): void {
		appendRow("graph_sessions", checkpoint);
	},
	readCheckpoints(): SessionCheckpoint[] {
		return readRows("graph_sessions", isCheckpoint);
	},
	upsertSource(source: NotesSource): void {
		ensureGraphFormat();
		const prev = readSourceMap()[source.id];
		const next = prev ? { ...source, extractions: prev.extractions } : source;
		getDb().prepare(
			"INSERT INTO graph_sources (user_id, id, data) VALUES (?, ?, ?) ON CONFLICT(user_id, id) DO UPDATE SET data = excluded.data",
		).run(currentUserId(), source.id, JSON.stringify(next));
	},
	readSources(): NotesSource[] {
		return Object.values(readSourceMap());
	},
	deleteSources(ids: ReadonlySet<string>): number {
		if (ids.size === 0) return 0;
		const db = getDb();
		let removed = 0;
		for (const id of ids) {
			removed += Number(db.prepare("DELETE FROM graph_sources WHERE user_id = ? AND id = ?").run(currentUserId(), id).changes);
		}
		return removed;
	},
	appendSourceUsage(id: string, entry: ExtractionRunUsage): void {
		const source = readSourceMap()[id];
		if (!source) return;
		source.extractions = source.extractions?.some((r) => r.startedAt === entry.startedAt)
			? source.extractions
			: [...(source.extractions ?? []), entry];
		getDb().prepare("UPDATE graph_sources SET data = ? WHERE user_id = ? AND id = ?").run(JSON.stringify(source), currentUserId(), id);
	},
	readPositions(): Record<string, Position> {
		const row = getDb().prepare("SELECT data FROM graph_positions WHERE user_id = ?").get(currentUserId()) as { data?: string } | undefined;
		if (!row?.data) return {};
		try {
			const parsed: unknown = JSON.parse(row.data);
			if (!isRecord(parsed) || !isRecord(parsed.positions)) return {};
			const out: Record<string, Position> = {};
			for (const [id, value] of Object.entries(parsed.positions)) {
				if (isPosition(value)) out[id] = { x: value.x, y: value.y };
			}
			return out;
		} catch {
			return {};
		}
	},
	writePositions(positions: Record<string, Position>): void {
		getDb().prepare(
			"INSERT INTO graph_positions (user_id, data, updated_at) VALUES (?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data, updated_at = excluded.updated_at",
		).run(currentUserId(), JSON.stringify({ positions, updatedAt: new Date().toISOString() }), new Date().toISOString());
	},
	rewriteLedgers(next: {
		nodes?: GraphNode[];
		chains?: GraphChain[];
		checkpoints?: SessionCheckpoint[];
	}): void {
		const db = getDb();
		db.exec("BEGIN");
		try {
			const tables: [keyof typeof next, "graph_nodes" | "graph_chains" | "graph_sessions"][] = [
				["nodes", "graph_nodes"],
				["chains", "graph_chains"],
				["checkpoints", "graph_sessions"],
			];
			for (const [key, table] of tables) {
				const records = next[key];
				if (records === undefined) continue;
				db.prepare(`DELETE FROM ${table} WHERE user_id = ?`).run(currentUserId());
				const insert = db.prepare(`INSERT INTO ${table} (user_id, data) VALUES (?, ?)`);
				for (const record of records) insert.run(currentUserId(), JSON.stringify(record));
			}
			db.exec("COMMIT");
		} catch (error) {
			db.exec("ROLLBACK");
			throw error;
		}
	},
};