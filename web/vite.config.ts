import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { readFileSync } from "node:fs";

const webDir = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(webDir, "..");
const pkg = JSON.parse(readFileSync(resolve(rootDir, "package.json"), "utf8")) as { version: string; homepage: string };

export default defineConfig({
	define: {
		"process.env.GALILEO_VERSION": JSON.stringify(pkg.version),
		"process.env.GALILEO_HOMEPAGE": JSON.stringify(pkg.homepage),
	},
	root: webDir,
	publicDir: resolve(rootDir, "public"),
	build: { outDir: resolve(webDir, "dist"), emptyOutDir: true },
	plugins: [react(), tailwindcss()],
	resolve: {
		alias: { "@": rootDir },
	},
	server: {
		proxy: { "/api": "http://127.0.0.1:3000" },
	},
});