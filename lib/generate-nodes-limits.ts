/** One import request: file bytes plus a bounded allowance for multipart metadata. */
export const MAX_GENERATE_NODES_BYTES = 25 * 1024 * 1024;
export const MAX_GENERATE_NODES_BODY_BYTES = 26 * 1024 * 1024;

/** The file types "Generate Nodes" takes; the client check, server check and picker `accept` all derive from this list. */
const GENERATE_NODES_EXTENSION_NAMES = ["txt", "md", "markdown", "rst", "org", "adoc", "tex", "pdf"];
export const GENERATE_NODES_EXTENSIONS = new RegExp(`\\.(?:${GENERATE_NODES_EXTENSION_NAMES.join("|")})$`, "i");
export const GENERATE_NODES_ACCEPT = GENERATE_NODES_EXTENSION_NAMES.map((name) => `.${name}`).join(",");
export const UNSUPPORTED_TYPE_MESSAGE = "This file type isn't supported. Use text, Markdown, or PDF.";

/** Contributor's relative-path contract: identity only, never a disk path.
 * Chromium may serialize the basename or the full webkitRelativePath. */
export function validGenerateNodesPath(path: string, filename: string): boolean {
	const parts = path.split("/");
	return path.length > 0 && path.length <= 1024 && !/[\\:\x00-\x1f\x7f]/.test(path)
		&& parts.every((part) => part.length > 0 && part !== "." && part !== "..")
		&& (parts.at(-1) === filename || path === filename);
}
