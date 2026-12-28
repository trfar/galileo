/**
 * ChatStore — the SQLite adapter (one row per chat in the `chats` table;
 * the full record lives in `data` as JSON, with id/kind/title/timestamps
 * promoted to columns for listing and user scoping).
 *
 * Implements core/ports.ts ChatStore. Read-modify-write discipline is
 * unchanged from the file adapter: every mutation loads the stored
 * record, edits it, and writes the whole record back in one statement.
 * The SILENCE LAW (push S6) still holds: only create/rename/delete emit
 * chats-changed.
 */

import { createHash } from "node:crypto";
import { emit } from "../core/events.ts";
import { currentUserId } from "../server/request-context.ts";
import { getDb } from "./db.ts";
import type { ChatStore, ChatWriteOptions } from "../core/ports.ts";
import type { ChatRecord, ChatSessionKindBinding, ChatSettings, ChatSummary, ExtractionRunUsage, ImageSnapshot, PlanTree, PluginSessionKindId, SavedChatRecord, SideChatThread, TurnUsage } from "../core/contracts.ts";
import { BOUND_PLUGIN_CHAT_VERSION, CURRENT_CHAT_VERSION, MAX_READABLE_CHAT_VERSION } from "../core/contracts.ts";
import { hasNoBoundRecord, savedSessionKindBinding } from "../core/session-kinds.ts";
import { sameAntigravityResume, validAntigravityResume, type AntigravityResumeReference, type StoredChatRecord, type StoredSideChatThread } from "../core/antigravity-resume.ts";
import type { GalileoMessage } from "../core/native-messages.ts";
import { activeProblemOf, danglingQuestionOf } from "../core/native-messages.ts";
import { phaseAt3Lh } from "../core/phases.ts";

interface ChatWriteObserver {
	committed(record: SavedChatRecord, transcriptChanged: boolean): void;
	invalidate(): void;
}
interface ChatWriteObservers {
	readonly adapters: WeakSet<ChatStore>;
	readonly byId: Map<string, Set<ChatWriteObserver>>;
}
const observerHost = globalThis as typeof globalThis & { __galileoChatWriteObservers?: ChatWriteObservers };
const writeObservers = observerHost.__galileoChatWriteObservers ??= { adapters: new WeakSet(), byId: new Map() };

/** Internal, live-only observation of committed records. */
export function observeChatWrites(store: ChatStore, id: string, observer: ChatWriteObserver): () => void {
	if (!writeObservers.adapters.has(store)) throw new Error("Record extraction requires an observable chat store");
	const observers = writeObservers.byId.get(id) ?? new Set();
	observers.add(observer);
	writeObservers.byId.set(id, observers);
	return () => {
		observers.delete(observer);
		if (observers.size === 0 && writeObservers.byId.get(id) === observers) writeObservers.byId.delete(id);
	};
}

function invalidateChatObservers(observers?: Set<ChatWriteObserver>): void {
	for (const observer of observers ?? []) {
		try { observer.invalidate(); } catch { /* The lease owns this latch. */ }
	}
}

function createChat(title: string, kind?: "practice" | PluginSessionKindId, binding?: ChatSessionKindBinding): SavedChatRecord {
	const plugin = kind !== undefined && kind !== "practice";
	const now = new Date().toISOString();
	const record: SavedChatRecord = {
		id: `chat_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`,
		title: title.trim() || "Untitled session",
		createdAt: now,
		updatedAt: now,
		messages: [],
		...(kind !== undefined ? { kind } : {}),
		...(plugin && binding ? {
			sessionKindBinding: {
				shape: binding.shape,
				...(binding.recordKindId !== undefined ? { recordKindId: binding.recordKindId } : {}),
				...(binding.lifecycle !== undefined ? { lifecycle: binding.lifecycle } : {}),
			},
			version: BOUND_PLUGIN_CHAT_VERSION,
		} : {}),
	};
	if (plugin && !savedSessionKindBinding(record)) throw new Error("Plugin chat creation requires a valid session binding");
	const saved = writeChat(record);
	emit("chats-changed", {});
	return saved;
}

interface StoredChatWithSideResume extends StoredChatRecord { sideChats?: StoredSideChatThread[] }
const publicSide = ({ antigravityResume: _native, ...thread }: StoredSideChatThread): SideChatThread => thread;
function publicChat(record: StoredChatWithSideResume): StoredChatRecord {
	return { ...record, ...(record.sideChats ? { sideChats: record.sideChats.map(publicSide) } : {}) };
}

function writeChat(record: StoredChatWithSideResume, mutation: "transcript" | "metadata" = "transcript"): StoredChatWithSideResume {
	const saved = record.kind === undefined || record.kind === "teach" || record.kind === "practice"
		? { ...record, version: CURRENT_CHAT_VERSION }
		: record;
	const userId = currentUserId();
	const owner = getDb().prepare("SELECT user_id FROM chats WHERE id = ?").get(saved.id) as { user_id?: string } | undefined;
	if (owner && owner.user_id !== userId) throw new Error("Chat belongs to another user");
	getDb().prepare(
		"INSERT INTO chats (id, user_id, kind, title, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET kind = excluded.kind, title = excluded.title, updated_at = excluded.updated_at, data = excluded.data WHERE chats.user_id = excluded.user_id",
	).run(saved.id, userId, typeof saved.kind === "string" ? saved.kind : null, saved.title, saved.createdAt, saved.updatedAt, JSON.stringify(saved));
	const observers = writeObservers.byId.get(saved.id);
	if (observers?.size) {
		try {
			const current: SavedChatRecord = mutation === "transcript" ? JSON.parse(JSON.stringify(saved)) : saved;
			for (const observer of observers) observer.committed(current, mutation === "transcript");
		} catch { invalidateChatObservers(observers); }
	}
	return saved;
}

function isJsonObject(value: unknown): value is object {
	return value !== null && typeof value === "object" && !Array.isArray(value);
}

function getStoredChat(id: string): StoredChatWithSideResume | null {
	const row = getDb().prepare("SELECT data FROM chats WHERE id = ? AND user_id = ?").get(id, currentUserId()) as { data?: string } | undefined;
	if (!row?.data) return null;
	let parsed: unknown;
	try { parsed = JSON.parse(row.data); } catch { return null; }
	if (!isJsonObject(parsed)) {
		console.error(`[chat ${id}] expected a JSON object — refusing to read it`);
		return null;
	}
	const v = "version" in parsed ? parsed.version : undefined;
	if (typeof v === "number" && v > MAX_READABLE_CHAT_VERSION) {
		console.error(`[chat ${id}] record stamped with schema version ${v} > ${MAX_READABLE_CHAT_VERSION} — this app build is older; refusing to read it`);
		return null;
	}
	const record = parsed as StoredChatWithSideResume;
	const { sideChats } = record;
	if (sideChats !== undefined && (!Array.isArray(sideChats) || !sideChats.every(thread =>
		isJsonObject(thread) && Array.isArray(thread.messages) && thread.messages.every(isJsonObject)
	))) {
		console.error(`[chat ${id}] malformed sideChats: expected thread objects with arrays of message objects — refusing to read it`);
		return null;
	}
	if (!validAntigravityResume(record.antigravityResume, record.messages?.length ?? 0)) delete record.antigravityResume;
	for (const thread of record.sideChats ?? []) if (!validAntigravityResume(thread.antigravityResume, thread.messages?.length ?? 0)) delete thread.antigravityResume;
	return record;
}

/** Owning user of a chat, without ALS scoping (background turns, extraction). */
export function chatUserId(id: string): string | null {
	const row = getDb().prepare("SELECT user_id FROM chats WHERE id = ?").get(id) as { user_id?: string } | undefined;
	return row?.user_id ?? null;
}

function getChat(id: string): StoredChatRecord | null {
	const record = getStoredChat(id);
	return record && publicChat(record);
}

/** Read canonical saved records for session evidence. Null is a coverage
 * gap, not an empty chat. */
export async function* readSavedChatsForEvidence(
	maxFileBytes: number,
	signal: AbortSignal,
	options?: { sessionId?: string; ordered?: boolean },
): AsyncGenerator<ChatRecord | null> {
	signal.throwIfAborted();
	const rows = getDb().prepare("SELECT id, data FROM chats WHERE user_id = ? ORDER BY id").all(currentUserId()) as { id: string; data: string }[];
	const ids = options?.sessionId === undefined ? rows.map((row) => row.id) : rows.filter((row) => row.id === options.sessionId).map((row) => row.id);
	const sorted = options?.ordered ? [...ids].sort() : ids;
	for (const id of sorted) {
		signal.throwIfAborted();
		if (!/^[A-Za-z0-9_-]+$/.test(id)) { yield null; continue; }
		const row = rows.find((candidate) => candidate.id === id);
		if (!row || Buffer.byteLength(row.data) > maxFileBytes) { yield null; continue; }
		try {
			const record = JSON.parse(row.data) as ChatRecord | null;
			if (!record || record.id !== id || typeof record.title !== "string" || typeof record.createdAt !== "string" ||
				typeof record.updatedAt !== "string" || !Array.isArray(record.messages) ||
				(record.version !== undefined && (!Number.isInteger(record.version) || record.version < 1 || record.version > CURRENT_CHAT_VERSION))) {
				yield null;
			} else {
				yield record;
			}
		} catch {
			signal.throwIfAborted();
			yield null;
		}
	}
}

function listChats(projectMessages?: (record: StoredChatRecord) => readonly GalileoMessage[]): ChatSummary[] {
	try {
		const rows = getDb().prepare("SELECT data FROM chats WHERE user_id = ? ORDER BY updated_at DESC").all(currentUserId()) as { data: string }[];
		return rows
			.map(({ data }) => {
				try {
					const record = JSON.parse(data) as StoredChatWithSideResume;
					if (typeof record.version === "number" && record.version > MAX_READABLE_CHAT_VERSION) return null;
					if (typeof record.updatedAt !== "string") {
						console.error(`[chat ${record.id}] expected updatedAt to be a string — skipping summary`);
						return null;
					}
					const { messages, tree, turns, extractions, imageSnapshots: _imageSnapshots, sideChats: _sideChats, sessionKindBinding: _sessionKindBinding, antigravityResume: _antigravityResume, hasRecord: _hasRecord, ...summary } = record as StoredChatRecord & { hasRecord?: unknown };
					const projected = projectMessages?.(publicChat(record)) ?? messages;
					return {
						...summary,
						kind: summary.kind ?? "teach",
						...(hasNoBoundRecord(record) ? { hasRecord: false as const } : {}),
						messageCount: messages.length,
						phase: phaseAt3Lh(messages),
						pendingQuestion: danglingQuestionOf(projected) !== null,
						pendingProblem: activeProblemOf(projected) !== null,
					};
				} catch (err) {
					console.error(`[chat] summary read or projection failed:`, err);
					return null;
				}
			})
			.filter((s): s is ChatSummary => s !== null);
	} catch {
		return [];
	}
}

function saveMessages(id: string, messages: GalileoMessage[], options?: ChatWriteOptions): void {
	const record = getStoredChat(id);
	if (!record) throw new Error(`Chat not found: ${id}`);
	const count = record.antigravityResume?.messageCount;
	if (count !== undefined && (messages.length < count ||
		JSON.stringify(messages.slice(0, count)) !== JSON.stringify(record.messages.slice(0, count)) ||
		messages.slice(count).some(m => m.role === "custom" && m.customType === "compaction"))) {
		delete record.antigravityResume;
	}
	const hasSideResume = record.sideChats?.some(thread => thread.antigravityResume) ?? false;
	if (hasSideResume && (messages.length < record.messages.length || JSON.stringify(messages.slice(0, record.messages.length)) !== JSON.stringify(record.messages) || messages.slice(record.messages.length).some(m => m.role === "custom" && m.customType === "compaction"))) {
		for (const thread of record.sideChats ?? []) delete thread.antigravityResume;
	}
	record.messages = messages;
	record.updatedAt = new Date().toISOString();
	writeChat(record, "transcript");
}

function saveAntigravityResume(id: string, reference?: AntigravityResumeReference): void {
	const record = getStoredChat(id);
	if (!record) throw new Error(`Chat not found: ${id}`);
	if (reference) {
		if (!validAntigravityResume(reference, record.messages.length)) throw new Error("Invalid Antigravity resume reference");
		record.antigravityResume = { sessionId: reference.sessionId, messageCount: reference.messageCount, fingerprint: reference.fingerprint };
	} else {
		if (!record.antigravityResume) return;
		delete record.antigravityResume;
	}
	writeChat(record, "metadata");
}

function saveImageSnapshot(id: string, snapshotId: string, image: ImageSnapshot): void {
	if (!/^[a-f0-9]{64}$/.test(snapshotId) || createHash("sha256").update(Buffer.from(image.data, "base64")).digest("hex") !== snapshotId) {
		throw new Error("Invalid image snapshot identity");
	}
	const record = getStoredChat(id);
	if (!record) throw new Error(`Chat not found: ${id}`);
	if (record.imageSnapshots?.[snapshotId]) return;
	record.imageSnapshots = { ...record.imageSnapshots, [snapshotId]: {
		mimeType: image.mimeType, data: image.data, width: image.width, height: image.height,
	} };
	writeChat(record, "metadata");
}

function appendTurnUsage(id: string, entry: TurnUsage, options?: ChatWriteOptions): void {
	const record = getStoredChat(id);
	if (!record) throw new Error(`Chat not found: ${id}`);
	record.turns = record.turns?.some((t) => t.id === entry.id)
		? record.turns
		: [...(record.turns ?? []), entry];
	writeChat(record, "metadata");
}

function appendExtractionUsage(id: string, entry: ExtractionRunUsage): void {
	const record = getStoredChat(id);
	if (!record) throw new Error(`Chat not found: ${id}`);
	record.extractions = record.extractions?.some((r) => r.startedAt === entry.startedAt)
		? record.extractions
		: [...(record.extractions ?? []), entry];
	writeChat(record, "metadata");
}

function saveSettings(id: string, settings: ChatSettings): void {
	const record = getStoredChat(id);
	if (!record) throw new Error(`Chat not found: ${id}`);
	record.settings = settings;
	writeChat(record, "metadata");
}

function renameChat(id: string, title: string): StoredChatRecord {
	const record = getStoredChat(id);
	if (!record) throw new Error(`Chat not found: ${id}`);
	record.title = title.trim() || "Untitled session";
	writeChat(record, "metadata");
	emit("chats-changed", {});
	return publicChat(record);
}

function deleteChat(id: string): boolean {
	const result = getDb().prepare("DELETE FROM chats WHERE id = ? AND user_id = ?").run(id, currentUserId());
	if (result.changes === 0) return false;
	invalidateChatObservers(writeObservers.byId.get(id));
	writeObservers.byId.delete(id);
	emit("chats-changed", {});
	return true;
}

function saveTree(id: string, tree: PlanTree): void {
	const record = getStoredChat(id);
	if (!record) throw new Error(`Chat not found: ${id}`);
	record.tree = tree;
	writeChat(record, "metadata");
}

function updateSideChats(id: string, update: (threads: SideChatThread[]) => SideChatThread[], options?: ChatWriteOptions): SideChatThread[] | null {
	const record = getStoredChat(id);
	if (!record) return null;
	const previous = record.sideChats ?? [];
	const next = update(previous.map(thread => structuredClone(publicSide(thread)))).map(publicSide);
	const stored = next.map(thread => {
		const old = previous.find(entry => entry.id === thread.id);
		const ref = old?.antigravityResume;
		return ref && JSON.stringify(thread.anchor) === JSON.stringify(old!.anchor) && thread.createdAt === old!.createdAt && JSON.stringify(thread.messages.slice(0, ref.messageCount)) === JSON.stringify(old!.messages.slice(0, ref.messageCount))
			? { ...thread, antigravityResume: ref } : thread;
	});
	if (stored.length > 0) record.sideChats = stored;
	else delete record.sideChats;
	writeChat(record, "metadata");
	return next;
}

function getSideAntigravityResume(id: string, threadId: string): AntigravityResumeReference | undefined {
	return getStoredChat(id)?.sideChats?.find(thread => thread.id === threadId)?.antigravityResume;
}

function saveSideAntigravityResume(id: string, thread: SideChatThread, expected: AntigravityResumeReference | undefined, reference?: AntigravityResumeReference, messages?: SideChatThread["messages"]): void {
	const record = getStoredChat(id);
	const stored = record?.sideChats?.find(entry => entry.id === thread.id);
	if (!record || !stored || stored.createdAt !== thread.createdAt || JSON.stringify(stored.anchor) !== JSON.stringify(thread.anchor) || JSON.stringify(stored.messages) !== JSON.stringify(thread.messages) || !sameAntigravityResume(stored.antigravityResume, expected)) throw new Error("Native side thread or reference changed or was removed");
	if (messages) stored.messages = messages;
	if (reference) {
		if (!validAntigravityResume(reference, stored.messages.length)) throw new Error("Invalid Antigravity resume reference");
		stored.antigravityResume = { sessionId: reference.sessionId, messageCount: reference.messageCount, fingerprint: reference.fingerprint };
	} else delete stored.antigravityResume;
	writeChat(record, "metadata");
}

export const chatStore: ChatStore = {
	createChat,
	getChat,
	listChats,
	saveAntigravityResume,
	saveMessages,
	saveImageSnapshot,
	saveTree,
	saveSettings,
	renameChat,
	deleteChat,
	appendTurnUsage,
	appendExtractionUsage,
	updateSideChats,
	getSideAntigravityResume,
	saveSideAntigravityResume,
};
writeObservers.adapters.add(chatStore);