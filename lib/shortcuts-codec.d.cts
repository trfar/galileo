export const SHORTCUTS_KEY: "galileo:keymap";
export const MAX_BYTES: number;
export function readShortcuts(raw: unknown): Record<string, string> | undefined;
export function writeShortcuts(overrides: Readonly<Record<string, unknown>>): string;
