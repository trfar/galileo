/**
 * The graph-family FORMAT STAMP (SQLite edition): version lives in the
 * `meta` table (key `graph_format_version`), with the legacy
 * data/graph/format.json consulted when no meta stamp exists yet.
 *
 * Contract unchanged from the file sidecar:
 *  - LAZY v1: NO stamp = v1; the first graph-family WRITE creates it.
 *    Reads never write.
 *  - Honest refusal: a stamp NEWER than this build makes graph-family
 *    reads THROW.
 */

import fs from "node:fs";
import { GRAPH_FORMAT_FILE } from "../../config.ts";
import { CURRENT_GRAPH_FORMAT_VERSION } from "../core/contracts/graph.ts";
import { getDb, metaGet, metaSet } from "./db.ts";

function legacyStampedVersion(): number | null {
	try {
		const parsed = JSON.parse(fs.readFileSync(GRAPH_FORMAT_FILE, "utf-8")) as { version?: unknown };
		return typeof parsed.version === "number" && Number.isInteger(parsed.version) ? parsed.version : null;
	} catch {
		return null;
	}
}

function stampedVersion(): number | null {
	const meta = metaGet("graph_format_version");
	if (meta !== null) {
		const parsed = Number(meta);
		return Number.isInteger(parsed) ? parsed : null;
	}
	return legacyStampedVersion();
}

/** READ-SIDE GUARD: throws when the data was written by a NEWER build. */
export function assertGraphFormat(): void {
	const v = stampedVersion();
	if (v !== null && v > CURRENT_GRAPH_FORMAT_VERSION) {
		throw new Error(
			`Graph data is stamped with format version ${v}, but this build understands only ${CURRENT_GRAPH_FORMAT_VERSION}. ` +
				"The app is older than its data — upgrade the app before touching the knowledge map.",
		);
	}
}

/** WRITE-SIDE STAMP: creates the stamp on the first graph-family write. */
export function ensureGraphFormat(): void {
	if (stampedVersion() !== null) return;
	getDb();
	metaSet("graph_format_version", String(CURRENT_GRAPH_FORMAT_VERSION));
}