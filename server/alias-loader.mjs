import { existsSync, readFileSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { join, resolve as resolvePath } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolvePath(fileURLToPath(new URL("..", import.meta.url)));
const require = createRequire(import.meta.url);
const ts = require("typescript");

function candidates(base) {
	return [base, `${base}.ts`, `${base}.tsx`, `${base}.js`, `${base}.mjs`, `${base}.cjs`, join(base, "index.ts"), join(base, "index.tsx"), join(base, "index.js")];
}

function probe(base) {
	for (const candidate of candidates(base)) {
		try {
			if (existsSync(candidate) && statSync(candidate).isFile()) return pathToFileURL(candidate).href;
		} catch { /* keep probing */ }
	}
	return null;
}

export function resolve(specifier, context, nextResolve) {
	if (specifier.startsWith("@/")) {
		const found = probe(join(root, specifier.slice(2)));
		if (found) return { url: found, shortCircuit: true };
	}
	if (specifier.startsWith(".") || specifier.startsWith("/")) {
		try {
			return nextResolve(specifier, context);
		} catch (error) {
			if (error?.code === "ERR_MODULE_NOT_FOUND" || error?.code === "ERR_UNSUPPORTED_DIR_IMPORT") {
				const base = specifier.startsWith("/") ? specifier : resolvePath(fileURLToPath(new URL(specifier, context.parentURL)));
				const found = probe(base);
				if (found) return { url: found, shortCircuit: true };
			}
			throw error;
		}
	}
	return nextResolve(specifier, context);
}

/** Node 26's strip-only mode rejects enums and constructor parameter
 * properties, both used in src/. Transpile project TypeScript on load
 * instead — no build step, src/ untouched. node_modules are left to
 * Node's own handling (they ship erasable or prebuilt JS). */
export function load(url, context, nextLoad) {
	if (url.startsWith("file:")) {
		const filePath = fileURLToPath(url);
		if ((filePath.endsWith(".ts") || filePath.endsWith(".tsx")) && filePath.startsWith(root + "/") && !filePath.includes("/node_modules/")) {
			const { outputText } = ts.transpileModule(readFileSync(filePath, "utf8"), {
				compilerOptions: {
					module: ts.ModuleKind.ESNext,
					target: ts.ScriptTarget.ES2022,
					jsx: ts.JsxEmit.ReactJSX,
					verbatimModuleSyntax: false,
				},
				fileName: filePath,
			});
			return { format: "module", source: outputText, shortCircuit: true };
		}
	}
	return nextLoad(url, context);
}
