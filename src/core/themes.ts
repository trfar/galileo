/**
 * THEMES (theme wave, 2026-11-04): the color vocabulary the user picks,
 * imports and exports, and its translation into the shadcn tokens the
 * components already consume. Pure and browser-safe: the layout (first
 * paint), the provider, the Settings section and the themes API share it.
 *
 * A theme is 12 hex colors plus the variant it renders as (dark/light).
 * Built-in presets live here; custom ones are JSON files under
 * config.THEMES_DIR (the ThemeStore port). The settings record names the
 * active theme by id and carries per-color OVERRIDES that survive every
 * theme switch (owner ruling: losing user config is worse than an odd
 * combination).
 */

import type { AppearanceSettings } from "./settings.ts";

/** The variant on screen: the `dark`/`light` class on <html>. */
export type ThemeMode = "dark" | "light";
/** Kept for the mode-aware renderers (graph canvas, mermaid). */
export type RenderedMode = ThemeMode;

/** The 12 theme colors, in the order the Settings grid shows them. */
export const THEME_COLOR_KEYS = [
	"background",
	"accent",
	"surface",
	"bold",
	"border",
	"italic",
	"text",
	"code",
	"textMuted",
	"error",
	"success",
	"warning",
] as const;

/** One of the twelve theme colors. */
export type ThemeColorKey = (typeof THEME_COLOR_KEYS)[number];
/** A full palette: every key, each a #hex. */
export type ThemeColors = Record<ThemeColorKey, string>;

/** The keys whose override lives in `appearance.colors` — the other three
 *  keep their pre-theme homes (`background`, `mdRendering.boldColor` and
 *  `mdRendering.italicColor`). */
export const COLOR_OVERRIDE_KEYS = [
	"surface",
	"border",
	"text",
	"textMuted",
	"accent",
	"code",
	"error",
	"success",
	"warning",
] as const;

/** A key whose override lives in `appearance.colors`. */
export type ColorOverrideKey = (typeof COLOR_OVERRIDE_KEYS)[number];
/** `appearance.colors`: hex wins over the theme; null/absent = the theme's color. */
export type AppearanceColorOverrides = Partial<Record<ColorOverrideKey, string | null>>;

/** The file / JSON shape (import and export). */
export interface ThemeFile {
	name: string;
	mode: ThemeMode;
	colors: ThemeColors;
}

/** A theme in the catalog: a preset (`builtin`) or an imported file,
 *  addressed by its slug id. */
export interface Theme extends ThemeFile {
	id: string;
	builtin: boolean;
}

/** The theme a record without `appearance.theme` renders. */
export const DEFAULT_THEME_ID = "ceniza";

/** #rgb / #rrggbb (case-insensitive). Mirrors settings.isHexColor without
 *  importing it (settings.ts imports this module's types). */
function isHex(value: unknown): value is string {
	return typeof value === "string" && /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(value);
}

/** Validate an imported theme: `{ ok: false, error }` names the first bad
 *  field so the import card can say what is wrong. Unknown keys drop. */
export function parseThemeFile(raw: unknown): { ok: true; theme: ThemeFile } | { ok: false, error: string } {
	if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false, error: "theme must be a JSON object" };
	const r = raw as Record<string, unknown>;
	if (typeof r.name !== "string" || !r.name.trim()) return { ok: false, error: "name must be a non-empty string" };
	if (!themeIdFromName(r.name)) return { ok: false, error: "name must contain a letter or digit" };
	if (r.mode !== "dark" && r.mode !== "light") return { ok: false, error: 'mode must be "dark" or "light"' };
	if (!r.colors || typeof r.colors !== "object" || Array.isArray(r.colors)) {
		return { ok: false, error: "colors must be an object" };
	}
	const c = r.colors as Record<string, unknown>;
	const colors = {} as ThemeColors;
	for (const key of THEME_COLOR_KEYS) {
		if (!isHex(c[key])) return { ok: false, error: `colors.${key} must be a #hex color` };
		colors[key] = c[key];
	}
	return { ok: true, theme: { name: r.name.trim(), mode: r.mode, colors } };
}

/** The sanitizer form: the theme, or null when anything is off. */
export function sanitizeThemeFile(raw: unknown): ThemeFile | null {
	const parsed = parseThemeFile(raw);
	return parsed.ok ? parsed.theme : null;
}

/** "Rosé Pine Moon" → "rose-pine-moon". Empty when nothing survives. */
export function themeIdFromName(name: string): string {
	return name
		.normalize("NFD")
		.replace(/[̀-ͯ]/g, "")
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, "-")
		.slice(0, 64)
		.replace(/^-+|-+$/g, "");
}

/** Valid theme ids: the slug grammar themeIdFromName produces. */
export function isThemeId(value: unknown): value is string {
	return typeof value === "string" && /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(value) && value.length <= 64;
}

function builtin(name: string, mode: ThemeMode, c: ThemeColors): Theme {
	return { id: themeIdFromName(name), name, mode, colors: c, builtin: true };
}

/** The presets, in grid order. Ceniza is the default (upstream
 *  trfar/ceniza, `hard` depth): the Theodore flat-black grounds
 *  (bg0/bg1/bg4 — neutral grey, not the Neovim warm charcoal, so it
 *  reads as flat black next to Cendre's warm ash), fg/fg_dim, ash
 *  accent, flint bold, clay italic, moss code, semantic error/ok/warn. Cendre
 *  (upstream Aejkatappaja/cendre, `hard`): bg0/bg1/bg4, fg/fg_dim,
 *  ember accent, brass bold, cinder italic, sap code, semantic
 *  error/ok/warn. Pastel: a gray-cream page with soft green, purple
 *  and orange inks. */
export const BUILTIN_THEMES: readonly Theme[] = [
	builtin("Ceniza", "dark", {
		background: "#130f0d", surface: "#1a1613", border: "#413a33", text: "#ece3d6", textMuted: "#aba29a",
		accent: "#d3bd9f", bold: "#a3c8e0", italic: "#d6956a", code: "#9cbd94",
		error: "#dd6f6f", success: "#74b984", warning: "#e0ac45",
	}),
	builtin("Cendre", "dark", {
		background: "#171311", surface: "#201b19", border: "#463e3a", text: "#e6d5c2", textMuted: "#a09384",
		accent: "#ea9875", bold: "#fcba81", italic: "#d1766e", code: "#99af6b",
		error: "#d25780", success: "#43b16a", warning: "#f4a21c",
	}),
	builtin("Pastel", "light", {
		background: "#f2f0e8", surface: "#e8e6dc", border: "#d6d3c6", text: "#4a4842", textMuted: "#8f8b80",
		accent: "#4f8a46", bold: "#4f8a46", italic: "#8a5cb5", code: "#b8623b",
		error: "#c0533f", success: "#4f8a46", warning: "#b8862c",
	}),
];

/** Ceniza, the default theme, and the fallback for a missing id. */
export const DEFAULT_THEME: Theme = BUILTIN_THEMES[0]!;

/** Preset ids are reserved: imports never take them, DELETE refuses them. */
export function isBuiltinThemeId(id: string): boolean {
	return BUILTIN_THEMES.some((t) => t.id === id);
}

/** The active theme: the record's id among builtins and customs, or
 *  Ceniza when the id is absent or its file is gone. */
export function resolveTheme(id: string | null | undefined, customs: readonly Theme[] = []): Theme {
	if (!id) return DEFAULT_THEME;
	return BUILTIN_THEMES.find((t) => t.id === id) ?? customs.find((t) => t.id === id) ?? DEFAULT_THEME;
}

/** The single place the two override homes merge onto the theme: the
 *  legacy keys (`background`, `mdRendering.boldColor/italicColor`) and
 *  `colors`. A null/absent override = the theme's color. */
export function effectiveColors(
	theme: ThemeFile,
	appearance: Pick<AppearanceSettings, "background" | "colors" | "mdRendering"> | undefined,
): ThemeColors {
	const out: ThemeColors = { ...theme.colors };
	if (!appearance) return out;
	if (isHex(appearance.background)) out.background = appearance.background;
	if (isHex(appearance.mdRendering?.boldColor)) out.bold = appearance.mdRendering.boldColor;
	if (isHex(appearance.mdRendering?.italicColor)) out.italic = appearance.mdRendering.italicColor;
	for (const key of COLOR_OVERRIDE_KEYS) {
		const v = appearance.colors?.[key];
		if (isHex(v)) out[key] = v;
	}
	return out;
}

/** Shift every channel by `add`, clamped to 0–255 (always #rrggbb out). */
export function shiftHex(hex: string, add: number): string {
	const n = hex.length === 4
		? hex.slice(1).split("").map((c) => parseInt(c + c, 16))
		: [parseInt(hex.slice(1, 3), 16), parseInt(hex.slice(3, 5), 16), parseInt(hex.slice(5, 7), 16)];
	return `#${n.map((c) => Math.min(255, Math.max(0, c + add)).toString(16).padStart(2, "0")).join("")}`;
}

/** The hover surface sits one step off `surface`: lighter on dark,
 *  darker on light (#1c1c1c → #2a2a2a, the original hand-picked hover). */
const HOVER_STEP = 14;

/** THE adapter: 12 theme colors → the CSS variables set on <html>.
 *  `--accent` stays the shadcn HOVER surface (derived from `surface`, so
 *  hovers never turn the highlight color); the theme's accent is
 *  `--galileo-accent` (ring, toggles, the selected theme card). */
export function themeVars(c: ThemeColors, mode: ThemeMode): Record<string, string> {
	return {
		"--background": c.background,
		"--foreground": c.text,
		"--card": c.surface,
		"--card-foreground": c.text,
		"--popover": c.surface,
		"--popover-foreground": c.text,
		"--primary": c.text,
		"--primary-foreground": c.background,
		"--secondary": c.surface,
		"--secondary-foreground": c.text,
		"--muted": c.surface,
		"--muted-foreground": c.textMuted,
		"--accent": shiftHex(c.surface, mode === "dark" ? HOVER_STEP : -HOVER_STEP),
		"--accent-foreground": c.text,
		"--destructive": c.error,
		"--border": c.border,
		"--input": c.border,
		"--ring": c.accent,
		"--galileo-accent": c.accent,
		"--galileo-line-strong": c.text,
		"--galileo-ink-strong": c.bold,
		"--galileo-ink-italic": c.italic,
		"--galileo-ink-code": c.code,
		"--galileo-error": c.error,
		"--galileo-success": c.success,
		"--galileo-warning": c.warning,
	};
}

/** Export: the active theme with every override applied — importing the
 *  file back reproduces exactly what is on screen. */
export function exportThemeFile(theme: ThemeFile, appearance: AppearanceSettings | undefined): ThemeFile {
	return { name: theme.name, mode: theme.mode, colors: effectiveColors(theme, appearance) };
}
