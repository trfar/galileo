import { currentAuthenticated, currentUserId } from "../../../src/server/request-context.ts";
import { getDb } from "../../../src/store/db.ts";

export async function GET() {
	if (!currentAuthenticated()) return Response.json({ error: "Authentication required" }, { status: 401 });
	const userId = currentUserId();
	const row = getDb().prepare("SELECT id, username, role, created_at FROM users WHERE id = ?").get(userId) as
		| { id: string; username: string; role: string; created_at: string }
		| undefined;
	if (!row) return Response.json({ error: "Not found" }, { status: 404 });
	return Response.json({ user: { id: row.id, username: row.username, role: row.role, createdAt: row.created_at } });
}