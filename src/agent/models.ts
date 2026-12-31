import {
	clampThinkingLevel,
	createModels,
	getSupportedThinkingLevels,
	type Api,
	type CacheRetention,
	type Model,
	type Models,
	type Provider,
	type SimpleStreamOptions,
	type StreamFunction,
} from "@earendil-works/pi-ai";
import { builtinProviders } from "@earendil-works/pi-ai/providers/all";
import { lazyApi, lazyStream } from "@earendil-works/pi-ai/api/lazy";
import type { ThinkingLevel } from "@earendil-works/pi-agent-core";
import { type ModelRole } from "../../config.ts";
import { CUSTOM_PROVIDER } from "../core/auth-keys.ts";
import { DEFAULT_THINKING_ORDER } from "../core/settings.ts";
import packageMetadata from "../../package.json" with { type: "json" };
import { capturePreparedBackgroundPayload } from "./background-capture.ts";

/** App identity is immutable and shared by Models and every native Agent.
 * Agent's default Pi attribution otherwise overrides the Models identity. */
export const APP_IDENTITY = Object.freeze({
	userAgent: Object.freeze({ custom: `galileo/${packageMetadata.version}` }),
	attribution: Object.freeze({ name: packageMetadata.name, url: packageMetadata.homepage }),
});

/**
 * The one engine factory every agent's model comes from (the pi-ai swap,
 * docs/archive/pi-engine-swap.md). BYOK ALL THE WAY DOWN (owner, 2026-09-22):
 * there are no factory pins — every engine resolves from a RESOLVED SPEC
 * (the settings chain's output) and the one builder here wires it to
 * pi-ai's federated catalogs.
 *
 * An "engine" is the model + the stream function the agent loop runs on —
 * the two things a test fake replaces. Production engines resolve the model
 * from pi-ai's static catalogs and stream through the same Models
 * collection.
 */

export interface PiEngine {
	model: Model<Api>;
	streamFn: StreamFunction;
	/** Internal run authority, checked after Pi/worker admission waits. */
	assertDispatch?: () => void;
	/** Native ACP uses the same captured source lifetime as the Pi transport. */
	acpAuthoritySignal?: AbortSignal;
	/** The initially resolved (config-or-settings, CLAMPED) thinking level.
	 *  Custom streams re-resolve the original preference per operation. */
	level?: ThinkingLevel;
}

/** Saved bindings need the guardable Codex SSE path; native Graph retains
 * the SDK's transport choice while using the supported dispatch fences. */
export type DispatchTransportPolicy = "saved-binding" | "native";

export type { ThinkingLevel };

// Route handlers can have separate module instances in Next.js. All of
// their collections see the same validated overlay without changing auth.
const CATALOG_KEY = Symbol.for("galileo.model-catalog-overlay");
const catalogGlobal = globalThis as typeof globalThis & { [CATALOG_KEY]?: ReadonlyMap<string, readonly Model<Api>[]> };

export function setModelCatalogOverlay(models: ReadonlyMap<string, readonly Model<Api>[]>): void {
	catalogGlobal[CATALOG_KEY] = models;
}

function withCatalogOverlay(provider: Provider): Provider {
	return {
		...provider,
		getModels: () => {
			const extra = catalogGlobal[CATALOG_KEY]?.get(provider.id);
			return extra?.length ? [...provider.getModels(), ...extra] : provider.getModels();
		},
		getAllModels: () => {
			const base = provider.getAllModels?.() ?? provider.getModels();
			const extra = catalogGlobal[CATALOG_KEY]?.get(provider.id);
			return extra?.length ? [...base, ...extra] : base;
		},
	};
}

let collection: ReturnType<typeof createModels> | undefined;
/** Per-request API-key resolution, injected by the server (the agent layer
 * never imports stores). Returns the requesting user's key for a plain-key
 * provider (saved, else the server's env fallback), or undefined for
 * providers that take no plain key — native auth resolves itself. */
export type KeyResolver = (provider: string) => string | undefined;
let keyResolver: KeyResolver | undefined;
export function configureKeyResolver(resolver: KeyResolver): void {
	keyResolver = resolver;
}

/** Per-dispatch custom-endpoint resolution, injected by the server: the
 * requesting user's provider + one of its models, built fresh from their
 * settings and credential — or null when not usable. Nothing custom is
 * registered in the shared collection, so users never see each other's
 * endpoints. */
export type CustomProviderResolver = (modelId: string) => { provider: Provider<Api>; model: Model<Api> } | null;
let customProviderResolver: CustomProviderResolver | undefined;
export function configureCustomProviderResolver(resolver: CustomProviderResolver): void {
	customProviderResolver = resolver;
}

/** The process-wide pi-ai Models collection — EVERY builtin provider's
 *  catalog (model slots wave, 2026-09-20): engines and the picker resolve
 *  against all of pi-ai's per-provider catalogs, so a settings slot can pin
 *  any native model id. Auth is resolved per request by pi-ai itself from
 *  keyPresent. Plain-key providers get their key injected per request
 *  through the injected key resolver (per user, never via the shared
 *  environment); a provider with no key simply fails its stream with
 *  "not configured" — honest, late, and unreachable through the picker,
 *  which gates on keyPresent. */
export function piModels() {
	if (!collection) {
		collection = createModels({ identity: APP_IDENTITY });
		for (const provider of builtinProviders()) {
			// Keep the native Bedrock implementation reachable by standalone tracing.
			// Pi's default Node-only loader hides this import from bundlers. Only
			// replace its lazy forwarding; preserve the native factory's auth/catalog.
			collection.setProvider(withCatalogOverlay(provider.id === "amazon-bedrock"
				? { ...provider, ...lazyApi(() => import("@earendil-works/pi-ai/api/bedrock-converse-stream")) }
				: provider.id === "anthropic" ? withAnthropicWorkspaceHeader(provider) : provider));
		}
	}
	return collection;
}



/** A fully-resolved model pin — the shape every engine now comes from:
 *  the settings-resolution chain's output (role override → slot, or the
 *  chat's conversation chain). thinkingLevel is OPTIONAL: unset means
 *  the baked default resolves here (owner 2026-09-22) — the first entry
 *  of DEFAULT_THINKING_ORDER the model supports. */
export interface ResolvedModelSpec {
	provider: string;
	id: string;
	thinkingLevel?: ThinkingLevel;
}

/** The first entry of the baked default order the model supports (owner,
 *  2026-09-22). A non-reasoning model reports exactly ["off"], so the
 *  order walk lands there naturally. */
export function defaultThinkingLevel(model: Model<Api>): ThinkingLevel {
	const supported = getSupportedThinkingLevels(model);
	for (const level of DEFAULT_THINKING_ORDER) {
		if (supported.includes(level)) return level;
	}
	return supported[0] ?? "off";
}

const GEMINI_SKIP_THOUGHT_SIGNATURE = "skip_thought_signature_validator";

const isPlainRecord = (value: unknown): value is Record<string, unknown> =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * Gemini 3+ requires a signature on the first function call of each model
 * step. Pi strips foreign signatures in `google-shared.js`; use Google's
 * documented migration sentinel, leaving parallel siblings and native
 * signatures untouched (including signatures on text or thinking parts).
 * https://ai.google.dev/gemini-api/docs/generate-content/thought-signatures
 */
export function ensureGeminiFunctionCallSignatures(payload: unknown): unknown {
	if (!isPlainRecord(payload) || !Array.isArray(payload.contents)) return payload;
	let contentsChanged = false;
	const nextContents = payload.contents.map((entry) => {
		if (!isPlainRecord(entry) || entry.role !== "model" || !Array.isArray(entry.parts)) return entry;
		const firstCall = entry.parts.findIndex((part) => isPlainRecord(part) && part.functionCall != null);
		if (firstCall === -1) return entry;
		const part = entry.parts[firstCall];
		if (typeof part.thoughtSignature === "string" && part.thoughtSignature.length > 0) return entry;
		const nextParts = entry.parts.slice();
		nextParts[firstCall] = { ...part, thoughtSignature: GEMINI_SKIP_THOUGHT_SIGNATURE };
		contentsChanged = true;
		return { ...entry, parts: nextParts };
	});
	return contentsChanged ? { ...payload, contents: nextContents } : payload;
}

const ANTHROPIC_ORIGIN = "https://api.anthropic.com";
const ANTHROPIC_WORKSPACE_HEADER = "anthropic-workspace-id";

/** Only native Anthropic Messages requests authenticated by API key may use
 * the configured workspace. Pi has resolved auth by the time it calls this
 * provider. Its key slot is also used for OAuth tokens, so check the final
 * wire auth header names, not the credential value or ambient key variables. */
function withAnthropicWorkspaceHeader(provider: Provider): Provider {
	return {
		...provider,
		streamSimple(model, context, options) {
			// With no resolved key, keep the original transport (including the
			// fetch identity Pi uses to cache workload federation clients).
			if (model.api !== "anthropic-messages" || model.baseUrl !== ANTHROPIC_ORIGIN || !options?.apiKey) {
				return provider.streamSimple(model, context, options);
			}
			const workspaceId = process.env.ANTHROPIC_WORKSPACE_ID?.trim();
			// A caller can explicitly suppress a header with null, which the SDK
			// removes before fetch. Respect that as well as a supplied value.
			if (!workspaceId || Object.keys(options.headers ?? {}).some((name) => name.toLowerCase() === ANTHROPIC_WORKSPACE_HEADER)) {
				return provider.streamSimple(model, context, options);
			}
			const fetch = options.fetch ?? globalThis.fetch;
			return provider.streamSimple(model, context, {
				...options,
				fetch(input, init) {
					const request = input instanceof Request ? input : undefined;
					const url = input instanceof URL ? input : URL.parse(typeof input === "string" ? input : input.url);
					const headers = init?.headers ?? request?.headers;
					// The Anthropic SDK passes a Headers instance to fetch after
					// merging and applying auth. Fail closed on any other shape.
					if (url?.origin !== ANTHROPIC_ORIGIN || url.pathname !== "/v1/messages"
						|| (init?.method ?? request?.method) !== "POST" || !(headers instanceof Headers)
						|| !headers.has("x-api-key") || headers.has("authorization") || headers.has(ANTHROPIC_WORKSPACE_HEADER)) {
						return fetch(input, init);
					}
					const updated = new Headers(headers);
					updated.set(ANTHROPIC_WORKSPACE_HEADER, workspaceId);
					// Fetch follows redirects below this guard, so it must not
					// carry the auto-added header to a different route. Still use
					// the caller's fetch for the per-attempt admission check.
					return fetch(input, { ...init, headers: updated, redirect: "error" });
				},
			});
		},
	};
}

function withGoogleSignatureGuard(
	model: Model<Api>,
	requestOptions: SimpleStreamOptions,
): SimpleStreamOptions {
	if (model.api !== "google-generative-ai" && model.api !== "google-vertex") {
		return requestOptions;
	}
	// Gemini 2.5 and earlier do not require signatures. Moving aliases may
	// resolve to Gemini 3 or later; do not apply this repair to Gemma or other
	// models that merely share a Google transport.
	const id = model.id.toLowerCase();
	const major = id.match(/^gemini-(\d+)/)?.[1];
	if (!(major && Number(major) >= 3) && !/^gemini-(?:flash|flash-lite|pro)-latest$/.test(id)) {
		return requestOptions;
	}
	const callerOnPayload = requestOptions.onPayload;
	return {
		...requestOptions,
		onPayload: async (payload, targetModel) => {
			const replaced = await callerOnPayload?.(payload, targetModel);
			const prepared = replaced !== undefined ? replaced : payload;
			const repaired = ensureGeminiFunctionCallSignatures(prepared);
			// Background capture's caller hook sees the payload before repair.
			// Replace that diagnostic snapshot with the final prepared body.
			if (repaired !== prepared) capturePreparedBackgroundPayload(repaired, targetModel);
			return repaired;
		},
	};
}

/** The production engine for a RESOLVED spec (model slots wave,
 *  2026-09-20): provider-aware catalog lookup + thinking clamp. The API
 *  key is resolved by pi-ai itself from the environment per request (the
 *  keys seam reflects file-saved keys into env), so the engine never
 *  hardcodes OpenRouter's. */
export function piEngineForSpec(spec: ResolvedModelSpec, background: boolean | (() => boolean) = true, cacheRetention?: () => CacheRetention | undefined, assertDispatch?: () => void, sessionSignal?: AbortSignal, transportPolicy: DispatchTransportPolicy = "saved-binding"): PiEngine {
	const models: Models = piModels();
	const custom = spec.provider === CUSTOM_PROVIDER.id;
	const customRuntime = custom ? customProviderResolver?.(spec.id) : undefined;
	const registeredModel = custom ? customRuntime?.model : models.getModel(spec.provider, spec.id);
	// Custom endpoint owners authorize image attempts independently of sparse
	// discovery metadata. Never promote the registered/catalog capabilities.
	const permitImages = (value: Model<Api>): Model<Api> => ({ ...value, input: ["text", "image"] });
	const model = custom && registeredModel ? permitImages(registeredModel) : registeredModel;
	if (!model) {
		throw new Error(`${spec.provider} catalog has no model ${spec.id}`);
	}
	// UNSET level → the baked default order (first entry the model
	// supports); SET level → pi's native nearest-clamp (model swaps keep
	// the user's intent and adapt honestly).
	const thinkingPreference = spec.thinkingLevel;
	const level = thinkingPreference
		? clampThinkingLevel(model, thinkingPreference)
		: defaultThinkingLevel(model);
	// A lesson's agent loop can stay alive through many tool calls. Remember
	// only that this is a custom route, never its configuration for that run.
	return {
		model,
		level,
		assertDispatch,
		// The agent loop forwards state.thinkingLevel as `reasoning` (undefined
		// = off on pi-ai's scale). Built-ins keep the factory clamp; custom
		// requests re-resolve thinking against their current metadata below.
		streamFn: (requestModel, context, options) => {
			// Read the slot preference for every operation, not just engine creation.
			// Unset adds NOTHING: native defaults/env and explicit caller options survive.
			const retention = cacheRetention?.();
			const requestOptions: SimpleStreamOptions = {
				...options,
				...(retention !== undefined ? { cacheRetention: retention } : {}),
				reasoning: level === "off" ? undefined : level,
			};
			// Plain-key providers: inject the requesting user's key per
			// request (explicit apiKey wins over provider auth resolution).
			if (!custom) {
				const apiKey = keyResolver?.(spec.provider);
				if (apiKey) requestOptions.apiKey = apiKey;
			}
			if (assertDispatch) {
				if (requestModel.api === "bedrock-converse-stream") {
					// Bedrock uses Smithy, not fetch. Its HTTP handlers check the
					// linked signal after AWS signing and before each send/retry.
					if (sessionSignal) requestOptions.signal = options?.signal ? AbortSignal.any([options.signal, sessionSignal]) : sessionSignal;
					requestOptions.onPayload = async (payload, model) => {
						const output = await options?.onPayload?.(payload, model);
						assertDispatch();
						return output;
					};
				} else {
					// Raw Pi Codex has a WebSocket send after async acquisition
					// that can't be guarded. Saved bindings use existing SSE instead;
					// native extraction keeps the unmodified transport selection.
					if (requestModel.api === "openai-codex-responses" && transportPolicy === "saved-binding") requestOptions.transport = "sse";
					// Models resolves auth and the SDK builds requests asynchronously.
					// The HTTP adapters call this again for each actual retry attempt.
					requestOptions.fetch = (input, init) => {
						assertDispatch();
						return (options?.fetch ?? globalThis.fetch)(input, init);
					};
				}
			}
			if (custom) {
				// Revalidate before EVERY upstream model operation, including later
				// tool-loop steps: rebuild from the requesting user's current
				// settings + credential, and resolve thinking from the ORIGINAL
				// preference (or existing default order), not a previous
				// metadata snapshot's clamp. Pi retains the setup of an
				// operation already in flight.
				const current = customProviderResolver?.(spec.id);
				if (!current) return lazyStream(requestModel, async () => { throw new Error("The selected custom model is unavailable."); });
				const currentLevel = thinkingPreference
					? clampThinkingLevel(current.model, thinkingPreference)
					: defaultThinkingLevel(current.model);
				const customModel = permitImages(current.model);
				// Stream through an ephemeral Models collection, not
				// provider.streamSimple directly: only ModelsImpl resolves
				// provider.auth (applyAuth), which is where the captured
				// credential — or the keyless placeholder — is supplied.
				// Direct dispatch leaves options.apiKey unset and the
				// completions adapter throws "No API key for provider".
				const customModels = createModels({ identity: APP_IDENTITY });
				customModels.setProvider(current.provider);
				return customModels.streamSimple(
					customModel,
					context,
					{ ...requestOptions, reasoning: currentLevel === "off" ? undefined : currentLevel },
				);
			}
			void background;
			const stream = models.streamSimple.bind(models);
			// Direct Anthropic auth is resolved per request. Keep full replay: Pi's
			// message-thread fingerprint does not include that rotating credential.
			const wireModel = requestModel.provider === "anthropic" && requestModel.api === "anthropic-messages"
				? { ...requestModel, compat: { ...requestModel.compat, supportsMessageThreads: false } }
				: requestModel;
			return stream(wireModel, context, withGoogleSignatureGuard(wireModel, requestOptions));
		},
	};
}

/** The LEGACY role entry point — BYOK made it an honest THROWER (owner,
 *  2026-09-22): no factory pins exist to fall back to, and this module
 *  cannot read settings (architecture law — the agent layer never
 *  imports the server layer). Production resolves the chain in
 *  chat-handler and ALWAYS injects engines; reaching this means a
 *  wiring bug, so it fails loudly instead of guessing a model. */
export function piEngineFor(role: ModelRole): PiEngine {
	throw new Error(
		`no configured model for role "${role}" — set your model slots (settings → models)`,
	);
}
