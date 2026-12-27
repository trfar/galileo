import assert from "node:assert/strict";
import { Readable } from "node:stream";
import { it } from "node:test";
import { matchRoute } from "../server/router.ts";
import { apiRequestRefusal } from "../src/server/desktop-access.ts";
import { createPluginDocumentConverter, MAX_DOCUMENT_BODY_BYTES } from "../src/server/plugin-documents.ts";
import { createPluginDocumentRoute, createPluginTransport } from "../src/server/plugin-transport.ts";

const origin = "http://localhost";
const documentPath = "/api/plugins/document-one/documents/markdown";
const result = { name: "small.txt", markdown: "small valid text 字", notices: [] as string[] };

it("router matches only the exact document endpoint, with decoded ids", () => {
	for (const path of [documentPath, `${documentPath}/`, "/api/plugins/document%2Done/documents/markdown", "/api/plugins/%64ocument-one/documents/markdown"]) {
		const match = matchRoute(new URL(path, origin).pathname);
		assert.equal(match?.entry.pattern, "/api/plugins/:id/documents/markdown", path);
	}
	assert.equal(matchRoute("/api/plugins/document-one/documents/markdown/extra"), null);
	assert.equal(matchRoute("/api/plugins/document-one/documents/markdownish"), null);
});

it("router retains API roots, siblings and lookalikes as distinct routes", () => {
	for (const [path, pattern] of [
		["/api/plugins", "/api/plugins"],
		["/api/plugins/document-one", "/api/plugins/:id"],
		["/api/plugins/document-one/call", "/api/plugins/:id/call"],
		["/api/plugins/document-one/documents", null],
		["/api/graph/import", "/api/graph/import"],
		["/api/events", "/api/events"],
		["/api/settings/prompts", "/api/settings/prompts"],
		["/api/settings/models", "/api/settings/:section"],
	] as const) assert.equal(matchRoute(path)?.entry.pattern ?? null, pattern, path);
});

async function multipartRequest(path: string, oversized: boolean) {
	const form = new FormData();
	form.append("file", new File([result.markdown], result.name));
	const sample = new Request(new URL(path, origin), { method: "POST", body: form });
	const prefix = Buffer.from(await sample.arrayBuffer());
	const chunk = Buffer.alloc(64 * 1024, 32);
	const chunks: Buffer[] = oversized ? [prefix, ...Array<Buffer>(417).fill(chunk)] : [prefix];
	const raw = Readable.from(chunks);
	return new Request(sample.url, { method: "POST", headers: sample.headers, body: raw, duplex: "half" } as unknown as RequestInit);
}

it("converter rejects oversized bodies by actual bytes", async () => {
	const request = await multipartRequest(documentPath, true);
	assert.equal(request.headers.has("content-length"), false);
	await assert.rejects(createPluginDocumentConverter().convert(request, new AbortController().signal), (error: unknown) => {
		assert.equal((error as { status?: number }).status, 413);
		assert.match((error as Error).message, /26 MiB/);
		return true;
	});
});

it("converter accepts a valid multipart document", async () => {
	const request = await multipartRequest(documentPath, false);
	assert.deepEqual(await createPluginDocumentConverter().convert(request, new AbortController().signal), result);
});

const methods = ["POST", "GET", "PUT", "PATCH", "DELETE", "HEAD", "OPTIONS"] as const;
/** Fail immediately on body access and independently count any internal reads. */
function unreadableRequest(method: typeof methods[number], headers?: HeadersInit, base: string = origin) {
	let reads = 0, bodyAccesses = 0;
	const body = new ReadableStream<Uint8Array>({
		pull() { reads++; throw new Error("This method must never read the upload"); },
	}, { highWaterMark: 0 });
	const request = new Request(new URL(documentPath, base), {
		method, headers, ...(method === "GET" || method === "HEAD" ? {} : { body, duplex: "half" }),
	} as RequestInit);
	Object.defineProperty(request, "body", { get() { bodyAccesses++; throw new Error("This method must never access the body"); } });
	return {
		request,
		assertUntouched() {
			assert.equal(bodyAccesses, 0, `${method}: body accessor`);
			assert.equal(reads, 0, `${method}: stream reads`);
			assert.equal(request.bodyUsed, false, `${method}: bodyUsed`);
		},
	};
}

it("document route refuses a disallowed Host for ALL methods before params, transport/getHost, or any body access", async t => {
	const getHost = t.mock.fn(async () => { throw new Error("Authorization must precede host composition"); });
	const transport = createPluginTransport({ getHost, directory: "/unused-document-route-test" });
	const convert = t.mock.method(transport, "convertDocument");
	const route = createPluginDocumentRoute(transport);
	const forbidden = { error: "This host name is not allowed. Use localhost or an IP address, or add the name to LH_ALLOWED_HOSTS." };
	for (const method of methods) {
		const upload = unreadableRequest(method, undefined, "http://rebind.attacker.example");
		let paramsAccesses = 0;
		const context = { get params(): Promise<{ id: string }> { paramsAccesses++; throw new Error("Authorization must precede params"); } };
		const response = method === "POST" ? await route.POST(upload.request, context) : await route[method](upload.request);
		assert.equal(response.status, 403, method);
		assert.equal(response.headers.get("Cache-Control"), "no-store", method);
		assert.deepEqual(await response.json(), forbidden, method);
		assert.equal(apiRequestRefusal(new Request(new URL("/api/settings", "http://rebind.attacker.example"), { method })), forbidden.error, `${method}: same gate policy`);
		assert.equal(paramsAccesses, 0, method);
		upload.assertUntouched();
	}
	assert.equal(convert.mock.callCount(), 0, "no resource operation before authority");
	assert.equal(getHost.mock.callCount(), 0, "no root composition before authority");
});

it("authorized document route methods preserve POST dispatch, empty 405s and OPTIONS 204 with Allow", async t => {
	const headers: Record<string, string> = {};
	const forwarded = Response.json(result, { headers: { "Cache-Control": "no-store" } });
	const convert = t.mock.fn(async (id: string, request: Request) => {
		assert.equal(id, "document-one");
		assert.equal(request, post);
		return forwarded;
	});
	const route = createPluginDocumentRoute({ convertDocument: convert });
	for (const method of methods) {
		if (method === "POST") continue;
		const upload = unreadableRequest(method, headers);
		const response = await route[method](upload.request);
		assert.equal(response.status, method === "OPTIONS" ? 204 : 405, method);
		if (method === "OPTIONS") assert.equal(response.headers.get("Allow"), "OPTIONS, POST");
		assert.equal(await response.text(), "", method);
		upload.assertUntouched();
	}
	assert.equal(convert.mock.callCount(), 0, "non-POST methods do not dispatch conversion");
	const form = new FormData(); form.append("file", new File([result.markdown], result.name));
	const post = new Request(new URL(documentPath, origin), { method: "POST", headers, body: form });
	assert.equal(await route.POST(post, { params: Promise.resolve({ id: "document-one" }) }), forwarded);
	assert.equal(convert.mock.callCount(), 1);
	assert.equal(post.bodyUsed, false, "route forwards the original request untouched");
});
