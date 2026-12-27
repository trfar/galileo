import { currentUserId } from "../../../src/server/request-context.ts";
import { createUser, deleteUser, listUsers } from "../../../src/server/auth.ts";
import { getDb } from "../../../src/store/db.ts";

function isAdmin(): boolean {
	const row = getDb().prepare("SELECT role FROM users WHERE id = ?").get(currentUserId()) as { role?: string } | undefined;
	return row?.role === "admin";
}

export async function GET() {
	if (!isAdmin()) return Response.json({ error: "Admin only" }, { status: 403 });
	return Response.json({ users: listUsers() });
}

export async function POST(req: Request) {
	if (!isAdmin()) return Response.json({ error: "Admin only" }, { status: 403 });
	const body = (await req.json().catch(() => null)) as { username?: unknown; password?: unknown } | null;
	if (typeof body?.username !== "string" || typeof body?.password !== "string") {
		return Response.json({ error: "Username and password are required" }, { status: 400 });
	}
	try {
		return Response.json({ user: createUser(body.username, body.password, "user") }, { status: 201 });
	} catch (error) {
		return Response.json({ error: error instanceof Error ? error.message : "Could not create user" }, { status: 400 });
	}
}

export async function DELETE(req: Request) {
	if (!isAdmin()) return Response.json({ error: "Admin only" }, { status: 403 });
	const id = new URL(req.url).searchParams.get("id");
	if (!id || id === currentUserId()) return Response.json({ error: "Cannot delete yourself" }, { status: 400 });
	if (!deleteUser(id)) return Response.json({ error: "User not found or protected" }, { status: 404 });
	return Response.json({ ok: true });
}
