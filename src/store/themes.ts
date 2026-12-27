/**
 * The custom-theme STORE (SQLite edition): one row per imported theme in
 * the `themes` table, re-validated on read (an invalid row is skipped,
 * never thrown). Builtins live in code (core/themes.ts).
 */

import { currentUserId } from "../server/request-context.ts";
import { getDb } from "./db.ts";
import type { ThemeStore } from "../core/ports.ts";
import { isBuiltinThemeId, isThemeId, sanitizeThemeFile, type Theme, type ThemeFile } from "../core/themes.ts";

function read(id: string): Theme | null {
	if (!isThemeId(id) || isBuiltinThemeId(id)) return null;
	const row = getDb().prepare("SELECT data FROM themes WHERE user_id = ? AND id = ?").get(currentUserId(), id) as { data?: string } | undefined;
	if (!row?.data) return null;
	try {
		const theme = sanitizeThemeFile(JSON.parse(row.data));
		return theme ? { ...theme, id, builtin: false } : null;
	} catch {
		return null;
	}
}

export const themeStore: ThemeStore = {
	listThemes(): Theme[] {
		const rows = getDb().prepare("SELECT id FROM themes WHERE user_id = ?").all(currentUserId()) as { id: string }[];
		return rows.map((row) => read(row.id)).filter((t): t is Theme => t !== null).sort((a, b) => a.id.localeCompare(b.id));
	},
	readTheme: read,
	writeTheme(id: string, theme: ThemeFile): void {
		if (!isThemeId(id) || isBuiltinThemeId(id)) throw new Error(`Invalid custom theme id "${id}"`);
		const file: ThemeFile = { name: theme.name, mode: theme.mode, colors: theme.colors };
		getDb().prepare("INSERT INTO themes (user_id, id, data) VALUES (?, ?, ?) ON CONFLICT(user_id, id) DO UPDATE SET data = excluded.data")
			.run(currentUserId(), id, JSON.stringify(file));
	},
	deleteTheme(id: string): void {
		if (!isThemeId(id) || isBuiltinThemeId(id)) return;
		getDb().prepare("DELETE FROM themes WHERE user_id = ? AND id = ?").run(currentUserId(), id);
	},
};