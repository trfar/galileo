import { authenticate, clearSessionCookie, createFirstAdmin, createSession, destroySession, needsSetup, parseSessionCookie, sessionCookie } from "../../../src/server/auth.ts";
import { currentIp, currentSecure } from "../../../src/server/request-context.ts";

export async function POST(req: Request) {
	const body = (await req.json().catch(() => null)) as { username?: unknown; password?: unknown; remember?: unknown } | null;
	if (typeof body?.username !== "string" || typeof body?.password !== "string") {
		return Response.json({ error: "Username and password are required" }, { status: 400 });
	}
	const ip = currentIp();
	if (needsSetup()) {
		try {
			const user = createFirstAdmin(body.username, body.password);
			const { token, expiresAt } = createSession(user.id, body.remember === true);
			return Response.json({ user }, { status: 201, headers: { "Set-Cookie": sessionCookie(token, expiresAt, currentSecure()) } });
		} catch (error) {
			return Response.json({ error: error instanceof Error ? error.message : "Setup failed" }, { status: 400 });
		}
	}
	const user = authenticate(body.username, body.password, ip);
	if (!user) return Response.json({ error: "Invalid username or password" }, { status: 401 });
	const { token, expiresAt } = createSession(user.id, body.remember === true);
	return Response.json({ user }, { headers: { "Set-Cookie": sessionCookie(token, expiresAt, currentSecure()) } });
}

export async function DELETE(req: Request) {
	const token = parseSessionCookie(req.headers.get("cookie"));
	destroySession(token);
	return Response.json({ ok: true }, { headers: { "Set-Cookie": clearSessionCookie(currentSecure()) } });
}
