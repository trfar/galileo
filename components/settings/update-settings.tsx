"use client";

import { SettingsRow } from "./controls.tsx";

export const APP_VERSION = process.env.GALILEO_VERSION ?? "";
const HOMEPAGE = process.env.GALILEO_HOMEPAGE ?? "";

export function UpdateSettings({
	version = APP_VERSION,
	homepage = HOMEPAGE,
}: {
	version?: string;
	homepage?: string;
}) {
	const releaseNotes = version && homepage ? `${homepage}/releases/tag/v${version}` : null;
	return (
		<SettingsRow
			label={`Version ${version || "unknown"}`}
			testid="row-version"
			hint={
				releaseNotes && <a href={releaseNotes} target="_blank" rel="noopener noreferrer" className="underline-offset-2 hover:text-foreground hover:underline" data-testid="release-notes">Release notes</a>
			}
		>
			<span />
		</SettingsRow>
	);
}
