import { AsyncLocalStorage } from "node:async_hooks";

/** The synthetic user used before any real account exists, and by
 * background paths that have no session. Real users get UUID ids. */
export const DEFAULT_USER_ID = "local";

export interface RequestContext {
	userId: string;
	ip: string;
	secure: boolean;
	/** False when no valid session resolved — the router falls back to
	 * `local` for the userId, but handlers must not treat that as a login. */
	authenticated: boolean;
}

const storage = new AsyncLocalStorage<RequestContext>();

export function currentUserId(): string {
	return storage.getStore()?.userId ?? DEFAULT_USER_ID;
}

/** The ALS user, or undefined when no request/turn context is active.
 * Key resolution uses this to fall back to env only — never to another
 * user's rows — for background paths without a session. */
export function currentRequestUserId(): string | undefined {
	return storage.getStore()?.userId;
}

export function currentIp(): string {
	return storage.getStore()?.ip ?? "unknown";
}

export function currentSecure(): boolean {
	return storage.getStore()?.secure ?? false;
}

export function currentAuthenticated(): boolean {
	return storage.getStore()?.authenticated ?? false;
}

export function runWithUser<T>(userId: string, fn: () => T): T {
	const store = storage.getStore();
	return storage.run({ userId, ip: store?.ip ?? "unknown", secure: store?.secure ?? false, authenticated: store?.authenticated ?? false }, fn);
}

export function runWithContext<T>(context: RequestContext, fn: () => T): T {
	return storage.run(context, fn);
}