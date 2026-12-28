"use client";

/**
 * The `:` command line (K4). Bottom bar, Normal-only (the registry's
 * `command-line` action, bound to `:`). Enter runs, Esc cancels, ↑/↓
 * walk history. Commands dispatch through the existing
 * `galileo:kbd-<action>` seams; an unknown name fuzzy-opens a session
 * via the sidebar, which answers `galileo:command-not-found` when
 * nothing matches.
 */

import { useEffect, useRef, useState } from "react";
import { useRouter } from "@/lib/navigation";
import {
	commandFor,
	kbdEventForAction,
	parseCommand,
} from "@/src/core";

const HISTORY_KEY = "galileo:cmd-history";
const HISTORY_MAX = 30;

function loadHistory(): string[] {
	try {
		const parsed = JSON.parse(window.localStorage.getItem(HISTORY_KEY) ?? "[]") as unknown;
		return Array.isArray(parsed) ? parsed.filter((entry): entry is string => typeof entry === "string") : [];
	} catch {
		return [];
	}
}

export function CommandLine() {
	const router = useRouter();
	const [open, setOpen] = useState(false);
	const [value, setValue] = useState("");
	const [error, setError] = useState<string | null>(null);
	const [history, setHistory] = useState<string[]>([]);
	const [historyIndex, setHistoryIndex] = useState(-1);
	const inputRef = useRef<HTMLInputElement>(null);

	useEffect(() => {
		const onOpen = () => {
			setValue("");
			setError(null);
			setHistoryIndex(-1);
			setHistory(loadHistory());
			setOpen(true);
		};
		window.addEventListener(kbdEventForAction("command-line"), onOpen);
		return () => window.removeEventListener(kbdEventForAction("command-line"), onOpen);
	}, []);

	useEffect(() => {
		if (open) inputRef.current?.focus();
	}, [open ]);

	const close = () => {
		setOpen(false);
		setError(null);
	};

	const run = (raw: string) => {
		const parsed = parseCommand(raw);
		if (!parsed) { close(); return; }
		const nextHistory = [raw, ...history.filter((entry) => entry !== raw)].slice(0, HISTORY_MAX);
		setHistory(nextHistory);
		try { window.localStorage.setItem(HISTORY_KEY, JSON.stringify(nextHistory)); } catch { /* storage optional */ }
		const def = commandFor(parsed.name);
		if (!def) {
			// Unknown name: fuzzy session open. The sidebar answers
			// galileo:command-not-found when nothing matches.
			window.dispatchEvent(new CustomEvent("galileo:command-open-session", { detail: { query: raw.replace(/^:/, "").trim() } }));
			return;
		}
		if (def.special === "practice") { router.push("/chat/new?mode=practice"); close(); return; }
		if (def.special === "next" || def.special === "prev") {
			window.dispatchEvent(new CustomEvent("galileo:command-session-step", { detail: { step: def.special === "next" ? 1 : -1 } }));
			close(); return;
		}
		if (def.action) window.dispatchEvent(new CustomEvent(kbdEventForAction(def.action)));
		close();
	};

	useEffect(() => {
		if (!open) return;
		const onNotFound = (e: Event) => {
			const query = (e as CustomEvent<{ query: string }>).detail?.query ?? "";
			setError(`No session matching “${query}”. Try :help.`);
		};
		window.addEventListener("galileo:command-not-found", onNotFound);
		return () => window.removeEventListener("galileo:command-not-found", onNotFound);
	}, [open ]);

	if (!open) return null;

	return (
		<div className="galileo-safe-bottom fixed inset-x-0 bottom-0 z-50 border-t border-border bg-background px-3 py-2" data-testid="command-line">
			{error && <p role="alert" className="mb-1 text-xs text-destructive">{error}</p>}
			<label className="flex items-center gap-2 font-mono text-sm">
				<span aria-hidden="true">:</span>
				<input
					ref={inputRef}
					type="text"
					value={value}
					aria-label="Command line"
					placeholder="new · practice · graph · sessions · find · model · settings · dictate · rename · next · prev · help · q · or a session name"
					className="min-w-0 flex-1 bg-transparent outline-none placeholder:text-muted-foreground/60"
					onChange={(e) => setValue(e.target.value)}
					onKeyDown={(e) => {
						if (e.key === "Enter") { e.preventDefault(); run(value); }
						else if (e.key === "Escape") { e.preventDefault(); close(); }
						else if (e.key === "ArrowUp") {
							e.preventDefault();
							const next = historyIndex < 0 ? history.length - 1 : Math.max(0, historyIndex - 1);
							if (history[next] !== undefined) { setHistoryIndex(next); setValue(history[next]!); }
						} else if (e.key === "ArrowDown") {
							e.preventDefault();
							if (historyIndex < 0) return;
							const next = historyIndex + 1;
							if (next >= history.length) { setHistoryIndex(-1); setValue(""); }
							else { setHistoryIndex(next); setValue(history[next]!); }
						}
					}}
				/>
			</label>
		</div>
	);
}
