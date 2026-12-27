/**
 * JobStore — the SQLite adapter: one row per background sub-agent job
 * (full record in `data`, identity columns promoted for dedup and
 * listing). Keyed by toolCallId for dedup. Writes announce jobs-changed
 * after the write lands.
 */

import { emit } from "../core/events.ts";
import { currentUserId } from "../server/request-context.ts";
import { getDb } from "./db.ts";
import type { JobStore } from "../core/ports.ts";
import type { CreateJobInit, JobPatch } from "../core/ports.ts";
import type { JobRecord } from "../core/contracts.ts";

function writeJob(record: JobRecord): void {
	const owner = getDb().prepare("SELECT user_id FROM jobs WHERE id = ?").get(record.id) as { user_id?: string } | undefined;
	if (owner && owner.user_id !== currentUserId()) throw new Error("Job belongs to another user");
	getDb().prepare(
		"INSERT INTO jobs (id, user_id, chat_id, tool_call_id, kind, status, created_at, updated_at, data) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET chat_id = excluded.chat_id, tool_call_id = excluded.tool_call_id, kind = excluded.kind, status = excluded.status, updated_at = excluded.updated_at, data = excluded.data WHERE jobs.user_id = excluded.user_id",
	).run(record.id, currentUserId(), record.chatId, record.toolCallId, record.kind, record.status, record.createdAt, record.updatedAt, JSON.stringify(record));
}

function createJob(init: CreateJobInit): JobRecord {
	const now = new Date().toISOString();
	const record: JobRecord = {
		id: `job_${Date.now().toString(36)}_${crypto.randomUUID().slice(0, 8)}`,
		kind: init.kind,
		chatId: init.chatId,
		toolCallId: init.toolCallId,
		...(init.input !== undefined ? { input: init.input } : {}),
		status: "running",
		activity: init.activity ?? "starting",
		createdAt: now,
		updatedAt: now,
		...(init.plugin ? { plugin: init.plugin } : {}),
	};
	writeJob(record);
	emit("jobs-changed", { chatId: init.chatId });
	return record;
}

function getJob(id: string): JobRecord | null {
	const row = getDb().prepare("SELECT data FROM jobs WHERE id = ? AND user_id = ?").get(id, currentUserId()) as { data?: string } | undefined;
	if (!row?.data) return null;
	try { return JSON.parse(row.data) as JobRecord; } catch { return null; }
}

function updateJob(id: string, patch: JobPatch): JobRecord | null {
	const record = getJob(id);
	if (!record) return null;
	const next: JobRecord = { ...record, ...patch, updatedAt: patch.updatedAt ?? new Date().toISOString() };
	writeJob(next);
	emit("jobs-changed", { chatId: next.chatId });
	return next;
}

function listJobs(chatId: string): JobRecord[] {
	const rows = getDb().prepare("SELECT data FROM jobs WHERE chat_id = ? AND user_id = ? ORDER BY updated_at DESC").all(chatId, currentUserId()) as { data: string }[];
	const jobs: JobRecord[] = [];
	for (const row of rows) {
		try { jobs.push(JSON.parse(row.data) as JobRecord); } catch { /* corrupt rows are skipped */ }
	}
	return jobs;
}

function findJobByToolCallId(chatId: string, toolCallId: string): JobRecord | null {
	return listJobs(chatId).find((j) => j.toolCallId === toolCallId) ?? null;
}

function deleteJobsForChat(chatId: string): number {
	const result = getDb().prepare("DELETE FROM jobs WHERE chat_id = ? AND user_id = ?").run(chatId, currentUserId());
	if (result.changes > 0) emit("jobs-changed", { chatId });
	return Number(result.changes);
}

export const jobStore: JobStore = {
	createJob,
	getJob,
	updateJob,
	listJobs,
	findJobByToolCallId,
	deleteJobsForChat,
};