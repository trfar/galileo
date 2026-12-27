import { currentUserId } from "../server/request-context.ts";
import { getDb } from "./db.ts";
import { emptySourceOrganization, parseSourceOrganization } from "../core/source-organization.ts";
import type { SourceOrganizationStore } from "../core/ports.ts";
import { emit } from "../core/events.ts";
import { assertGraphFormat, ensureGraphFormat } from "./graph-format.ts";

export const sourceOrganizationStore: SourceOrganizationStore = {
	read() {
		assertGraphFormat();
		const row = getDb().prepare("SELECT data FROM source_organization WHERE user_id = ?").get(currentUserId()) as { data?: string } | undefined;
		if (!row?.data) return emptySourceOrganization();
		return parseSourceOrganization(JSON.parse(row.data));
	},
	write(state) {
		assertGraphFormat();
		const valid = parseSourceOrganization(state);
		ensureGraphFormat();
		getDb().prepare("INSERT INTO source_organization (user_id, data) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET data = excluded.data")
			.run(currentUserId(), JSON.stringify(valid));
		emit("sources-changed", {});
	},
};
