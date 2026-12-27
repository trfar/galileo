import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { matchRoute, ROUTES } from "../server/router.ts";

describe("router table", () => {
	it("covers all 56 route files", () => {
		assert.equal(ROUTES.length, 56);
		assert.equal(new Set(ROUTES.map((route) => route.file)).size, 56);
	});

	it("matches static, param and catch-all segments", () => {
		assert.equal(matchRoute("/api/chats")?.entry.pattern, "/api/chats");
		assert.deepEqual(matchRoute("/api/chats/abc-1")?.params, { id: "abc-1" });
		assert.deepEqual(matchRoute("/api/chats/abc/images/snap-2")?.params, { id: "abc", snapshotId: "snap-2" });
		assert.deepEqual(matchRoute("/api/plugins/p1/assets/js/main.js")?.params, { id: "p1", file: ["js", "main.js"] });
		assert.deepEqual(matchRoute("/api/settings/prompts/a/b/c")?.params, { segment: ["a", "b", "c"] });
		assert.equal(matchRoute("/api/plugins/p1/assets"), null, "catch-all needs at least one segment");
	});

	it("prefers static segments over params", () => {
		assert.equal(matchRoute("/api/settings/prompts")?.entry.pattern, "/api/settings/prompts");
		assert.equal(matchRoute("/api/settings/models")?.entry.pattern, "/api/settings/:section");
		assert.equal(matchRoute("/api/graph/sources/folders/f1")?.entry.pattern, "/api/graph/sources/folders/:id");
		assert.equal(matchRoute("/api/chats/new")?.entry.pattern, "/api/chats/:id", "chat ids are params; /chat/new is a page route, not an API route");
	});

	it("decodes params and rejects unknown paths", () => {
		assert.deepEqual(matchRoute("/api/plugins/document%2Done/documents/markdown")?.params, { id: "document-one" });
		assert.equal(matchRoute("/api/unknown"), null);
		assert.equal(matchRoute("/"), null);
		assert.equal(matchRoute("/chat/new"), null);
	});
});