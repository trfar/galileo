/**
 * Graph render settings (SQLite edition): one row per user in the
 * `graph_render_settings` table. Sanitized on read and write
 * (core/render-settings.ts).
 */

import { currentUserId } from "../server/request-context.ts";
import { getDb } from "./db.ts";
import { DEFAULT_RENDER_SETTINGS, sanitizeRenderSettings, type GraphRenderSettings } from "../core/render-settings.ts";
import { assertGraphFormat, ensureGraphFormat } from "./graph-format.ts";

/** The persisted settings, or null when none exist yet (first boot). */
export function readRenderSettings(): GraphRenderSettings | null {
	assertGraphFormat();
	const row = getDb().prepare("SELECT data FROM graph_render_settings WHERE user_id = ?").get(currentUserId()) as { data?: string } | undefined;
	if (!row?.data) return null;
	try {
		return sanitizeRenderSettings(JSON.parse(row.data));
	} catch {
		return null;
	}
}

/** Persist settings (sanitized). Returns what was written. */
export function writeRenderSettings(raw: unknown): GraphRenderSettings {
	const settings = sanitizeRenderSettings(raw);
	ensureGraphFormat();
	getDb().prepare("INSERT INTO graph_render_settings (user_id, data) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data")
		.run(currentUserId(), JSON.stringify(settings));
	return settings;
}

export { DEFAULT_RENDER_SETTINGS };
