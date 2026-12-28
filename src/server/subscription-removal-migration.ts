/**
 * One-time subscription-removal migration. Runs once on first boot after
 * upgrade (gated by a meta flag): deletes legacy subscription credential
 * files and rewrites persisted model pins from the removed subscription
 * providers to their API-key equivalents — `chatgpt` -> `openai`,
 * `xai-subscription` -> `xai` — only when the model id exists in the
 * target provider's catalog. GitHub Copilot pins have no API-key
 * replacement and are always cleared. Unmapped pins clear to unset
 * (BYOK refusal), never silently re-billed.
 */
import { existsSync, rmSync } from "node:fs";
import path from "node:path";
import { AUTH_FILE } from "../../config.ts";
import { getDb, metaGet, metaSet } from "../store/db.ts";
import { piModels } from "../agent/models.ts";
import { BACKGROUND_MODEL_ROLES, MODEL_SLOTS } from "../core/settings.ts";

const FLAG = "subscription-removal-v1";
const CREDENTIAL_FILES = ["chatgpt-credentials.json", "github-copilot-credentials.json", "xai-credentials.json"];
const REPLACEMENTS: Record<string, string> = { chatgpt: "openai", "xai-subscription": "xai" };
const REMOVED = new Set(["github-copilot-subscription"]);

type ModelRef = { provider: string; id: string };

function migrateModel(model: unknown): ModelRef | undefined {
	if (!model || typeof model !== "object" || Array.isArray(model)) return undefined;
	const { provider, id } = model as Record<string, unknown>;
	if (typeof provider !== "string" || typeof id !== "string") return undefined;
	if (REMOVED.has(provider)) return undefined;
	const target = REPLACEMENTS[provider];
	if (!target) return { provider, id };
	return piModels().getModel(target, id) ? { provider: target, id } : undefined;
}

function migrateHolder(holder: Record<string, unknown>): boolean {
	const model = holder.model;
	if (!model || typeof model !== "object" || Array.isArray(model)) return false;
	const migrated = migrateModel(model);
	if (migrated && migrated.provider === (model as ModelRef).provider && migrated.id === (model as ModelRef).id) return false;
	if (migrated) holder.model = migrated;
	else delete holder.model;
	return true;
}

function isRecord(value: unknown): value is Record<string, unknown> {
	return !!value && typeof value === "object" && !Array.isArray(value);
}

export function runSubscriptionRemovalMigration(): void {
	if (metaGet(FLAG)) return;
	const db = getDb();
	let changed = 0;
	for (const row of db.prepare("SELECT user_id, data FROM settings").all() as { user_id: string; data: string }[]) {
		try {
			const data = JSON.parse(row.data) as Record<string, unknown>;
			let dirty = false;
			if (isRecord(data.models)) for (const slot of MODEL_SLOTS) if (isRecord(data.models[slot])) dirty ||= migrateHolder(data.models[slot]);
			if (isRecord(data.agent) && isRecord(data.agent.models)) for (const role of BACKGROUND_MODEL_ROLES) if (isRecord(data.agent.models[role])) dirty ||= migrateHolder(data.agent.models[role]);
			if (dirty) { db.prepare("UPDATE settings SET data = ? WHERE user_id = ?").run(JSON.stringify(data), row.user_id); changed++; }
		} catch { /* Unparseable rows stay untouched; reads sanitize them. */ }
	}
	for (const row of db.prepare("SELECT id, data FROM chats").all() as { id: string; data: string }[]) {
		try {
			const data = JSON.parse(row.data) as Record<string, unknown>;
			if (isRecord(data.settings) && migrateHolder(data.settings)) {
				db.prepare("UPDATE chats SET data = ? WHERE id = ?").run(JSON.stringify(data), row.id);
				changed++;
			}
		} catch { /* Same as above. */ }
	}
	for (const file of CREDENTIAL_FILES) {
		const target = path.join(path.dirname(AUTH_FILE), file);
		if (existsSync(target)) { rmSync(target, { force: true }); console.log(`[migration] Removed legacy subscription credential file: ${target}`); }
	}
	metaSet(FLAG, "1");
	if (changed) console.log(`[migration] Subscription removal: migrated ${changed} persisted record(s) to API-key providers.`);
}
