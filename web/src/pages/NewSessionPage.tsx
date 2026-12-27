import { useEffect, useState } from "react";
import { useSearchParams } from "react-router";
import { NewSession } from "@/components/new-session";
import { ComposerModelDisplay } from "@/components/model-picker";
import { isPluginSessionKindId, slotsConfigured, type UserSettings } from "@/src/core";

export function NewSessionPage() {
	const [searchParams] = useSearchParams();
	const [record, setRecord] = useState<UserSettings | null>(null);
	const [loaded, setLoaded] = useState(false);
	useEffect(() => {
		let cancelled = false;
		fetch("/api/settings")
			.then((response) => response.ok ? response.json() as Promise<{ settings?: UserSettings | null }> : null)
			.then((data) => {
				if (cancelled) return;
				setRecord(data?.settings ?? null);
				setLoaded(true);
			})
			.catch(() => { if (!cancelled) setLoaded(true); });
		return () => { cancelled = true; };
	}, []);
	if (!loaded) return null;
	const kind = searchParams.get("kind");
	const mode = kind && isPluginSessionKindId(kind) ? kind : searchParams.get("mode") === "practice" ? "practice" : "teach";
	const strong = record?.models?.strong;
	return (
		<ComposerModelDisplay seed={{ model: strong?.model, thinkingLevel: strong?.thinkingLevel }}>
			<NewSession initialConfigured={slotsConfigured(record?.models)} mode={mode} />
		</ComposerModelDisplay>
	);
}