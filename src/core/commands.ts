/**
 * The `:` command line (K4). Pure parsing and the command registry; the
 * bar itself lives in components/command-line.tsx and dispatches through
 * the existing `galileo:kbd-<action>` seams, so a command is just a
 * second front door to the registry. An unknown name is treated as a
 * session title to fuzzy-open (handled by the sidebar, which owns the
 * chat list).
 */

import type { KeyAction } from "./keyboard.ts";

export interface ParsedCommand {
	name: string;
	args: string;
}

export function parseCommand(input: string): ParsedCommand | null {
	const body = input.trim().replace(/^:/, "").trim();
	if (!body) return null;
	const [name, ...rest] = body.split(/\s+/);
	return { name: (name ?? "").toLowerCase(), args: rest.join(" ") };
}

export interface CommandDef {
	name: string;
	description: string;
	/** Registry action the command dispatches, when it maps 1:1. */
	action?: KeyAction;
	/** Non-registry behavior handled by command-line.tsx / the sidebar. */
	special?: "practice" | "next" | "prev" | "fuzzy";
}

export const COMMANDS: readonly CommandDef[] = [
	{ name: "new", description: "New teaching session", action: "new-session" },
	{ name: "practice", description: "New practice session", special: "practice" },
	{ name: "graph", description: "Graph view", action: "jump-graph" },
	{ name: "home", description: "Graph view", action: "jump-graph" },
	{ name: "sessions", description: "Search sessions", action: "sessions-search" },
	{ name: "find", description: "Find in session / graph search", action: "find" },
	{ name: "model", description: "Model selector", action: "open-model-picker" },
	{ name: "settings", description: "Open settings", action: "open-settings" },
	{ name: "dictate", description: "Toggle dictation", action: "toggle-dictation" },
	{ name: "rename", description: "Rename current session", action: "rename-session" },
	{ name: "next", description: "Next session", special: "next" },
	{ name: "prev", description: "Previous session", special: "prev" },
	{ name: "help", description: "Shortcut cheat sheet", action: "cheat-sheet" },
	{ name: "q", description: "Go home (graph view)", action: "jump-graph" },
];

export function commandFor(name: string): CommandDef | undefined {
	return COMMANDS.find((command) => command.name === name);
}
