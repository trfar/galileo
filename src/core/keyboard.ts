/**
 * Keyboard shortcuts (shortcut wave, 2026-09-17) — the single source of truth
 * for every app action that has a binding. This module is PURE (no React, no
 * window access at module scope beyond the guarded helpers) so it can render
 * a cheat sheet, match events, and — at the settings milestone — drive a
 * user-editable key map without touching any component.
 *
 * Design (owner-approved plan):
 * - Tab is DEAD: browser tab-focus navigation is abandoned entirely. Tab
 *   does nothing; Shift+Tab alone cycles the thinking level.
 * - Esc is a layered dismiss: topmost popover (each popover stopPropagation's
 *   its own Esc) → dictation stop → abort in-flight turn.
 * - The key map persists overrides in localStorage (`galileo:keymap`, overrides
 *   only) merged over DEFAULT_BINDINGS — the settings wave adds the editor.
 *   The desktop app also keeps them in a device file (saved-shortcuts.ts).
 *
 * Binding strings are normalized, cross-platform:
 *   "alt+d"    — alt = Alt/Option on every platform (left or right);
 *              ⌘ is accepted as an alias on macOS only. Ctrl never
 *              produces a binding: it belongs to the browser, the OS,
 *              and text editing (Ctrl+Z, Ctrl+Enter).
 *   "shift+tab", "alt+arrowdown", "alt+shift+f", "?", "f2", "escape"
 * Order is fixed: alt, shift, then the key. Legacy "mod+" bindings
 * (pre-Alt-primary) are migrated to "alt+" on read.
 */

export type KeyAction =
	| "toggle-dictation"
	| "open-model-picker"
	| "cycle-thinking"
	| "toggle-sidebar"
	| "toggle-right-panel"
	| "close-right-panel-tab"
	| "sessions-search"
	| "jump-graph"
	| "new-session"
	| "rename-session"
	| "cheat-sheet"
	| "find"
	| "question-focus"
	| "question-next-row"
	| "question-prev-row"
	| "question-pick-row"
	| "question-pick-number"
	| "question-submit"
	| "open-settings"
	| "toggle-user-thinking"
	| "toggle-why"
	| "toggle-agent-thinking"
	| "open-session-structure"
	| "toggle-question-thread"
	| "focus-panel-left"
	| "focus-panel-right"
	| "scroll-up"
	| "scroll-down"
	| "scroll-half-up"
	| "scroll-half-down";

/** Where Settings and the cheat sheet group an action. The dispatcher and
 *  mounted surfaces enforce each action's runtime scope. */
export type KeyScope = "global" | "chat" | "graph" | "right-panel";

export interface KeyActionDef {
	id: KeyAction;
	/** Cheat-sheet label. */
	label: string;
	scope: KeyScope;
	/** "" = unbound until the user assigns a key in Settings → Keyboard. */
	binding: string;
	/** Display-only (cheat sheet) — contextual keys a SURFACE owns (the
	 *  question dock's row machine); never dispatched from the registry,
	 *  so they can't leak to pages where the surface isn't mounted. */
	displayOnly?: boolean;
}

export const KEYBOARD_ACTIONS: readonly KeyActionDef[] = [
	{ id: "toggle-dictation", label: "Toggle dictation", scope: "global", 	binding: "alt+d" },
	{ id: "open-settings", label: "Open settings", scope: "global", 	binding: "alt+," },
	{ id: "open-model-picker", label: "Model selector", scope: "chat", 	binding: "alt+k" },
	{ id: "cycle-thinking", label: "Cycle thinking level", scope: "chat", binding: "shift+tab" },
	{ id: "toggle-sidebar", label: "Toggle sessions sidebar", scope: "global", 	binding: "alt+b" },
	{ id: "toggle-right-panel", label: "Toggle right panel", scope: "global", 	binding: "alt+shift+b" },
	{ id: "close-right-panel-tab", label: "Close right panel tab", scope: "right-panel", 	binding: "alt+w" },
	{ id: "sessions-search", label: "Search sessions", scope: "global", 	binding: "alt+shift+f" },
	{ id: "focus-panel-left", label: "Focus the panel to the left", scope: "global", binding: "alt+arrowleft" },
	{ id: "focus-panel-right", label: "Focus the panel to the right", scope: "global", binding: "alt+arrowright" },
	{ id: "scroll-up", label: "Scroll up", scope: "global", binding: "" },
	{ id: "scroll-down", label: "Scroll down", scope: "global", binding: "" },
	{ id: "scroll-half-up", label: "Scroll up half a page", scope: "global", binding: "" },
	{ id: "scroll-half-down", label: "Scroll down half a page", scope: "global", binding: "" },
	// (The Alt+↑/↓/↵ session cycle was RETIRED, owner 2026-10-10: barely
	// used, felt laggy. Session navigation lives IN the search now — ↑/↓
	// walk the filtered list, Enter opens (first match when nothing
	// walked) — see sidebar.tsx's search input.)
	{ id: "jump-graph", label: "Graph view", scope: "global", 	binding: "alt+g" },
	{ id: "new-session", label: "New session", scope: "global", 	binding: "alt+n" },
	{ id: "rename-session", label: "Rename session", scope: "chat", binding: "f2" },
	{ id: "toggle-user-thinking", label: "Toggle all your thinking", scope: "chat", 	binding: "alt+t" },
	{ id: "toggle-why", label: "Toggle all Why", scope: "chat", 	binding: "alt+y" },
	{ id: "toggle-agent-thinking", label: "Toggle all agent thinking", scope: "chat", binding: "" },
	{ id: "open-session-structure", label: "Open Session Structure", scope: "chat", binding: "" },
	{ id: "toggle-question-thread", label: "Question · ask for a nudge (side thread)", scope: "chat", 	binding: "alt+j" },
	// Mod+F is surface-scoped: graph node search and session text Find share
	// one action/binding. Only the currently mounted surface listens.
	{ id: "find", label: "Find", scope: "global", 	binding: "alt+f" },
	{ id: "cheat-sheet", label: "Shortcut cheat sheet", scope: "global", binding: "?" },
	// The question dock's row machine (wave B) — displayOnly: the dock owns
	// the keys while a question is expanded; the registry never dispatches
	// them, so bare arrows stay free everywhere else.
	{ id: "question-focus", label: "Question · focus thinking ↔ rows", scope: "chat", binding: "tab", displayOnly: true },
	// (The model-menu entries — "walk results" ↑/↓, "pick result" ↵ — were
	// REMOVED, owner 2026-10-10: obvious in-field menu navigation, never
	// dispatched, never rebindable — not settings material. The menu's own
	// arrow machine (menu-shell.tsx) is unchanged.)
	{ id: "question-next-row", label: "Question · next row", scope: "chat", binding: "arrowdown", displayOnly: true },
	{ id: "question-prev-row", label: "Question · previous row", scope: "chat", binding: "arrowup", displayOnly: true },
	{ id: "question-pick-row", label: "Question · pick row", scope: "chat", binding: "space", displayOnly: true },
	{ id: "question-pick-number", label: "Question · select row by number", scope: "chat", binding: "1–9", displayOnly: true },
	{ id: "question-submit", label: "Question · submit", scope: "chat", binding: "enter", displayOnly: true },
];

export type KeymapAction = KeyAction | `plugin:${string}:${string}`;
export type KeymapOverrides = Partial<Record<KeymapAction, string>>;
export const KEYMAP_CHANGED_EVENT = "galileo:keymap-changed";
const STORAGE_KEY = "galileo:keymap";

/** Legacy "mod+" bindings (pre-Alt-primary) read as "alt+". */
export function normalizeBinding(binding: string): string {
	return binding.startsWith("mod+") ? "alt+" + binding.slice(4) : binding;
}

/** localStorage overrides ({actionId: binding}), read on every call; the
 *  settings editor writes this key. Guarded: SSR and a corrupt/absent store
 *  both fall back to defaults. Legacy "mod+" spellings are migrated. */
export function loadOverrides(): KeymapOverrides {
	if (typeof window === "undefined") return {};
	try {
		const raw = window.localStorage.getItem(STORAGE_KEY);
		if (!raw) return {};
		const parsed = JSON.parse(raw) as KeymapOverrides;
		if (parsed && typeof parsed === "object") {
			const migrated: KeymapOverrides = {};
			for (const [id, binding] of Object.entries(parsed)) {
				if (typeof binding === "string") migrated[id as KeymapAction] = normalizeBinding(binding);
			}
			return migrated;
		}
	} catch {
		/* corrupt store = defaults */
	}
	return {};
}

/** Write the full overrides map ({actionId: binding}) — the settings
 *  editor's rebind/reset persistence. Guarded: SSR no-ops. An empty
 *  map clears the store entirely (all-defaults). */
export function saveOverrides(overrides: KeymapOverrides): void {
	if (typeof window === "undefined") return;
	try {
		if (Object.keys(overrides).length) window.localStorage.setItem(STORAGE_KEY, JSON.stringify(overrides));
		else window.localStorage.removeItem(STORAGE_KEY);
	} catch {
		/* storage unavailable = overrides don't persist, defaults keep working */
	}
	window.dispatchEvent?.(new window.Event(KEYMAP_CHANGED_EVENT));
}

/** The live key map: defaults with user overrides applied. */
export function effectiveKeymap(): Map<string, KeyAction> {
	const overrides = loadOverrides();
	const map = new Map<string, KeyAction>();
	// Saved keys go in last: a default, such as a newly added one, never takes
	// a key the learner chose for something else.
	for (const saved of [false, true]) for (const def of KEYBOARD_ACTIONS) {
		if (def.displayOnly) continue; // surface-owned, never dispatched
		if ((overrides[def.id] !== undefined) !== saved) continue;
		const binding = overrides[def.id] ?? def.binding;
		if (typeof binding === "string" && binding) map.set(binding, def.id);
	}
	return map;
}

/** Which action a normalized binding fires, if any (override-aware). */
export function actionForBinding(binding: string): KeyAction | undefined {
	return effectiveKeymap().get(binding);
}

/** The effective (override-aware) binding for one action — display use. */
export function bindingForAction(id: KeyAction): string {
	const overrides = loadOverrides();
	const def = KEYBOARD_ACTIONS.find((a) => a.id === id);
	if (!def) return "";
	return overrides[id] ?? def.binding;
}

/**
 * Normalize a KeyboardEvent to a canonical binding string. Rules:
 * - the primary modifier is Alt (left or right); ⌘ is an alias on macOS
 *   only. Ctrl and non-mac ⌘ produce no binding (""), so browser and
 *   text-editing chords never reach the registry.
 * - a printable key ("?") bakes its shift in: "shift+/?" collapses to "?".
 * - with the primary modifier held, a single non-ASCII character falls
 *   back to its physical A–Z/comma position (Russian Alt+"л" → alt+k,
 *   Option+K reporting "˚" at KeyK → alt+k). ASCII characters keep
 *   following `key`, including AZERTY/Dvorak mappings.
 */
export function eventBinding(e: KeyboardEvent): string {
	if (e.ctrlKey || (e.metaKey && !IS_MAC)) return "";
	const primary = e.altKey || e.metaKey;
	// A bare printable key bakes its shift into the character ("?" not
	// "shift+/"), so it returns alone. With the primary modifier riding
	// along, shift is explicit (⌥⇧F = "alt+shift+f"); non-printable keys
	// (Tab, arrows) always keep their shift (Shift+Tab = "shift+tab").
	if (e.key.length === 1 && !primary) return e.key.toLowerCase();
	const mods: string[] = [];
	if (primary) mods.push("alt");
	if (e.shiftKey) mods.push("shift");
	return [...mods, modifiedKey(e)].join("+");
}

/** The key part of a modified binding. A non-ASCII `key` (the layout's own
 *  letter) falls back to `code` — KeyK → "k", Comma → "," — the only keys the
 *  registry binds by character. */
function modifiedKey(e: KeyboardEvent): string {
	const key = e.key.toLowerCase();
	// Inspect the reported character: lowercasing can expand it (İ → i̇).
	if (e.key.length !== 1 || e.key <= "\x7f" || !(e.altKey || (IS_MAC && e.metaKey))) return key;
	if (e.code === "Comma") return ",";
	const letter = /^Key([A-Z])$/.exec(e.code);
	return letter?.[1] ? letter[1].toLowerCase() : key;
}

/** The window event name a registry action dispatches/answers on —
 *  the ONE spelling shared by the dispatcher (keyboard-shortcuts) and
 *  every surface listener. Born from the ⌘B bug (owner interlude
 *  2026-09-25): the sidebar listened on the pre-convention name
 *  "galileo:toggle-sidebar" while the dispatcher sent "galileo:kbd-toggle-sidebar",
 *  so ⌘B silently did nothing. With both sides composing through this
 *  helper the mismatch is structurally impossible.
 */
export function kbdEventForAction(action: KeyAction): string {
	return `galileo:kbd-${action}`;
}

/** The real origin, including a field inside a plugin's open shadow root. */
export function keyOrigin(e: KeyboardEvent): HTMLElement | null {
	return (e.composedPath?.()[0] ?? e.target) as HTMLElement | null;
}

/** Inputs that hold no text. They keep only the keys they use. */
const CONTROL_INPUTS = new Set(["checkbox", "radio", "range", "button", "submit", "reset", "image", "file", "color"]);
const SPACE_CONTROLS = "button, summary, audio, video, [role='button'], [role='checkbox'], [role='radio'], [role='switch'], input[type='checkbox'], input[type='radio'], input[type='button'], input[type='submit'], input[type='reset'], input[type='image'], input[type='file'], input[type='color']";
const SLIDERS = "input[type='range'], [role='slider']";
const RADIOS = "input[type='radio'], [role='radio']";

/** A typing surface: a text input, textarea, select or contentEditable. */
export function isTextField(target: HTMLElement): boolean {
	const tag = target.tagName;
	if (tag === "INPUT") return !CONTROL_INPUTS.has((target.getAttribute("type") ?? "").toLowerCase());
	if (tag === "TEXTAREA" || tag === "SELECT") return true;
	return target.isContentEditable;
}

/** True when the event lands in a typing surface. In one, only mod/alt combos
 *  (and Tab, which types nothing) may fire — bare keys belong to the field. */
export function isTypingSurface(e: KeyboardEvent): boolean {
	const target = keyOrigin(e);
	return !!target && isTextField(target);
}

/** Whatever is focused goes first. A press with no modifier belongs to a
 *  text field; Space belongs to the button or checkbox it would activate,
 *  and arrows and paging keys to a slider. Controls that handle other keys
 *  claim them with preventDefault. */
export function focusKeepsKey(e: KeyboardEvent): boolean {
	if (e.metaKey || e.ctrlKey || e.altKey) return false;
	if (isTypingSurface(e)) return true;
	const target = keyOrigin(e);
	if (e.key === " ") return !!target?.closest?.(SPACE_CONTROLS);
	if (/^(?:Arrow(?:Up|Down|Left|Right)|Home|End|PageUp|PageDown)$/.test(e.key) && target?.closest?.(SLIDERS)) return true;
	return e.key.startsWith("Arrow") && !!target?.closest?.(RADIOS);
}

/** macOS styling for binding display ("⌘D", "⇧⇥", "⌥↑"). */
export const IS_MAC =
	typeof navigator !== "undefined" && /mac/i.test(navigator.platform || navigator.userAgent);

const ALT_GLYPH = IS_MAC ? "⌥" : "Alt+";
const SHIFT_GLYPH = IS_MAC ? "⇧" : "Shift+";

const KEY_GLYPH: Record<string, string> = {
	arrowup: "↑",
	arrowdown: "↓",
	arrowleft: "←",
	arrowright: "→",
	enter: "↵",
	tab: "⇥",
	escape: "Esc",
	space: "Space",
	" ": "Space",
};

/** Format a binding for display: "alt+shift+f" → "⌥⇧F". Legacy "mod+"
 *  spellings (un-migrated plugin defaults) display the same as "alt+". */
export function formatBinding(binding: string): string {
	if (!binding) return "";
	const glyphs: string[] = [];
	let rest = binding;
	while (true) {
		if ((rest.startsWith("alt+") || rest.startsWith("mod+")) && rest.length > 4) {
			glyphs.push(ALT_GLYPH);
			rest = rest.slice(4);
		} else if (rest.startsWith("shift+") && rest.length > 6) {
			glyphs.push(SHIFT_GLYPH);
			rest = rest.slice(6);
		} else {
			break;
		}
	}
	const keyGlyph = KEY_GLYPH[rest] ?? rest.toUpperCase();
	return glyphs.join("") + keyGlyph;
}
