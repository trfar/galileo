import { needsSetup } from "../../../src/server/auth.ts";

export async function GET() {
	return Response.json({ needsSetup: needsSetup() });
}
