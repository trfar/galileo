import { createHash, randomBytes, randomUUID, scryptSync, timingSafeEqual } from "node:crypto";
import { getDb, importLegacyAuthKeysOnce } from "../store/db.ts";

export const SESSION_COOKIE = "galileo_session";
export const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
export const REMEMBER_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const THROTTLE_WINDOW_MS = 15 * 60 * 1000;
const THROTTLE_MAX_FAILURES = 5;

export interface UserRecord {
	id: string;
	username: string;
	role: "admin" | "user";
	createdAt: string;
}

interface UserRow {
	id: string;
	username: string;
	password_hash: string | null;
	role: string;
	created_at: string;
}

function toUser(row: UserRow): UserRecord {
	return { id: row.id, username: row.username, role: row.role === "admin" ? "admin" : "user", createdAt: row.created_at };
}

export function hashPassword(password: string): string {
	const salt = randomBytes(16);
	const hash = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 });
	return `scrypt:${salt.toString("hex")}:${hash.toString("hex")}`;
}

export function verifyPassword(password: string, stored: string | null): boolean {
	if (!stored) return false;
	const [scheme, saltHex, hashHex] = stored.split(":");
	if (scheme !== "scrypt" || !saltHex || !hashHex) return false;
	const expected = Buffer.from(hashHex, "hex");
	const actual = scryptSync(password, Buffer.from(saltHex, "hex"), 64, { N: 16384, r: 8, p: 1 });
	return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export function needsSetup(): boolean {
	const row = getDb().prepare("SELECT COUNT(*) AS n FROM users WHERE password_hash IS NOT NULL").get() as { n: number };
	return row.n === 0;
}

function validateNewUser(username: string, password: string): string {
	const clean = username.trim();
	if (!/^[A-Za-z0-9._-]{3,32}$/.test(clean)) throw new Error("Username must be 3–32 letters, numbers, dots, underscores or dashes");
	if (!password) throw new Error("Password is required");
	return clean;
}

function insertUser(username: string, password: string, role: "admin" | "user"): UserRecord {
	const db = getDb();
	if (db.prepare("SELECT id FROM users WHERE username = ? COLLATE NOCASE").get(username)) throw new Error("That username is taken");
	const id = randomUUID();
	const now = new Date().toISOString();
	db.prepare("INSERT INTO users (id, username, password_hash, role, created_at) VALUES (?, ?, ?, ?, ?)")
		.run(id, username, hashPassword(password), role, now);
	return { id, username, role, createdAt: now };
}

export function createUser(username: string, password: string, role: "admin" | "user" = "user"): UserRecord {
	return insertUser(validateNewUser(username, password), password, role);
}

/** First-run setup: the first account becomes the admin. The setup check
 * and the insert run in one IMMEDIATE transaction, so two concurrent
 * first logins cannot both create an admin. */
export function createFirstAdmin(username: string, password: string): UserRecord {
	const clean = validateNewUser(username, password);
	const db = getDb();
	db.exec("BEGIN IMMEDIATE");
	try {
		const row = db.prepare("SELECT COUNT(*) AS n FROM users WHERE password_hash IS NOT NULL").get() as { n: number };
		if (row.n > 0) throw new Error("Setup is already complete");
		const user = insertUser(clean, password, "admin");
		db.exec("COMMIT");
		try { importLegacyAuthKeysOnce(); } catch { /* retried on next boot */ }
		return user;
	} catch (error) {
		db.exec("ROLLBACK");
		throw error;
	}
}

export function listUsers(): UserRecord[] {
	return (getDb().prepare("SELECT * FROM users WHERE password_hash IS NOT NULL ORDER BY created_at").all() as unknown as UserRow[]).map(toUser);
}

export function deleteUser(id: string): boolean {
	const db = getDb();
	const target = db.prepare("SELECT role FROM users WHERE id = ?").get(id) as { role?: string } | undefined;
	if (!target || target.role === "admin") return false;
	const admins = db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin' AND password_hash IS NOT NULL").get() as { n: number };
	if (admins.n <= 0) return false;
	return db.prepare("DELETE FROM users WHERE id = ?").run(id).changes > 0;
}

function throttleKey(username: string, ip: string): string {
	return `${username.trim().toLowerCase()}|${ip || "unknown"}`;
}

export function isThrottled(username: string, ip: string): boolean {
	const row = getDb().prepare("SELECT failures, first_failure_at FROM login_attempts WHERE key = ?").get(throttleKey(username, ip)) as
		| { failures: number; first_failure_at: string }
		| undefined;
	if (!row) return false;
	if (Date.now() - Date.parse(row.first_failure_at) > THROTTLE_WINDOW_MS) {
		getDb().prepare("DELETE FROM login_attempts WHERE key = ?").run(throttleKey(username, ip));
		return false;
	}
	return row.failures >= THROTTLE_MAX_FAILURES;
}

function recordFailure(username: string, ip: string): void {
	const key = throttleKey(username, ip);
	const now = new Date().toISOString();
	const row = getDb().prepare("SELECT failures, first_failure_at FROM login_attempts WHERE key = ?").get(key) as
		| { failures: number; first_failure_at: string }
		| undefined;
	if (!row || Date.now() - Date.parse(row.first_failure_at) > THROTTLE_WINDOW_MS) {
		getDb().prepare("INSERT INTO login_attempts (key, failures, first_failure_at, last_failure_at) VALUES (?, 1, ?, ?) ON CONFLICT(key) DO UPDATE SET failures = 1, first_failure_at = excluded.first_failure_at, last_failure_at = excluded.last_failure_at").run(key, now, now);
	} else {
		getDb().prepare("UPDATE login_attempts SET failures = failures + 1, last_failure_at = ? WHERE key = ?").run(now, key);
	}
}

export function authenticate(username: string, password: string, ip: string): UserRecord | null {
	if (isThrottled(username, ip)) return null;
	const row = getDb().prepare("SELECT * FROM users WHERE username = ? COLLATE NOCASE").get(username.trim()) as UserRow | undefined;
	if (!row || !verifyPassword(password, row.password_hash)) {
		recordFailure(username, ip);
		return null;
	}
	getDb().prepare("DELETE FROM login_attempts WHERE key = ?").run(throttleKey(username, ip));
	return toUser(row);
}

function hashToken(token: string): string {
	return createHash("sha256").update(token).digest("hex");
}

export function createSession(userId: string, remember: boolean): { token: string; expiresAt: string } {
	const token = randomBytes(32).toString("hex");
	const now = new Date();
	const expiresAt = new Date(now.getTime() + (remember ? REMEMBER_TTL_MS : SESSION_TTL_MS));
	getDb().prepare("INSERT INTO sessions (id, user_id, created_at, expires_at, last_seen_at, remember) VALUES (?, ?, ?, ?, ?, ?)")
		.run(hashToken(token), userId, now.toISOString(), expiresAt.toISOString(), now.toISOString(), remember ? 1 : 0);
	return { token, expiresAt: expiresAt.toISOString() };
}

export function resolveSession(token: string | undefined): UserRecord | null {
	if (!token) return null;
	const row = getDb().prepare("SELECT * FROM sessions WHERE id = ?").get(hashToken(token)) as
		| { user_id: string; expires_at: string; remember: number }
		| undefined;
	if (!row) return null;
	const now = Date.now();
	if (Date.parse(row.expires_at) <= now) {
		getDb().prepare("DELETE FROM sessions WHERE id = ?").run(hashToken(token));
		return null;
	}
	// Sliding expiry for remembered sessions; short sessions keep their deadline.
	if (row.remember) {
		const expiresAt = new Date(now + REMEMBER_TTL_MS).toISOString();
		getDb().prepare("UPDATE sessions SET expires_at = ?, last_seen_at = ? WHERE id = ?").run(expiresAt, new Date().toISOString(), hashToken(token));
	} else {
		getDb().prepare("UPDATE sessions SET last_seen_at = ? WHERE id = ?").run(new Date().toISOString(), hashToken(token));
	}
	const user = getDb().prepare("SELECT * FROM users WHERE id = ?").get(row.user_id) as UserRow | undefined;
	return user?.password_hash ? toUser(user) : null;
}

export function destroySession(token: string | undefined): void {
	if (!token) return;
	getDb().prepare("DELETE FROM sessions WHERE id = ?").run(hashToken(token));
}

export function sessionCookie(token: string, expiresAt: string, secure: boolean): string {
	const parts = [`${SESSION_COOKIE}=${token}`, "HttpOnly", "Path=/", "SameSite=Lax", `Expires=${new Date(expiresAt).toUTCString()}`];
	if (secure) parts.push("Secure");
	return parts.join("; ");
}

export function clearSessionCookie(secure: boolean): string {
	const parts = [`${SESSION_COOKIE}=`, "HttpOnly", "Path=/", "SameSite=Lax", "Expires=Thu, 01 Jan 1970 00:00:00 GMT"];
	if (secure) parts.push("Secure");
	return parts.join("; ");
}

export function parseSessionCookie(header: string | null): string | undefined {
	if (!header) return undefined;
	for (const part of header.split(";")) {
		const [name, ...rest] = part.trim().split("=");
		if (name === SESSION_COOKIE) return rest.join("=") || undefined;
	}
	return undefined;
}

export function requestIsSecure(req: { socket?: unknown; headers: Record<string, unknown> }): boolean {
	if ((req.socket as { encrypted?: boolean } | undefined)?.encrypted) return true;
	if (process.env.GALILEO_SECURE_COOKIE === "1") return true;
	return req.headers["x-forwarded-proto"] === "https";
}

export function clientIp(req: { socket?: unknown; headers: Record<string, unknown> }): string {
	const forwarded = req.headers["x-forwarded-for"];
	if (typeof forwarded === "string" && forwarded) return forwarded.split(",")[0]!.trim();
	return (req.socket as { remoteAddress?: string } | undefined)?.remoteAddress ?? "unknown";
}