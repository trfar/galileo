import { useEffect, useState } from "react";
import { Home } from "@/components/home";
import { ComposerModelDisplay } from "@/components/model-picker";
import { resolveSettings, slotsConfigured, type UserSettings } from "@/src/core";

async function fetchSettings(): Promise<UserSettings | null> {
	const response = await fetch("/api/settings");
	if (!response.ok) return null;
	const data = (await response.json()) as { settings?: UserSettings | null };
	return data.settings ?? null;
}

export function HomePage() {
	const [record, setRecord] = useState<UserSettings | null>(null);
	const [loaded, setLoaded] = useState(false);
	useEffect(() => {
		let cancelled = false;
		fetchSettings().then((value) => {
			if (cancelled) return;
			setRecord(value);
			setLoaded(true);
		});
		return () => { cancelled = true; };
	}, []);
	if (!loaded) return null;
	const strong = record?.models?.strong;
	return (
		<ComposerModelDisplay seed={{ model: strong?.model, thinkingLevel: strong?.thinkingLevel }}>
			<Home initialConfigured={slotsConfigured(record?.models)} rendering={resolveSettings(record).graph.rendering} />
		</ComposerModelDisplay>
	);
}