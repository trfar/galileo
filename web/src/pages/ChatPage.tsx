import { useEffect, useState } from "react";
import { useParams, useSearchParams } from "react-router";
import { ChatFromSeed } from "@/components/chat";
import { useSwipeGuard } from "@/components/use-swipe-guard";
import { serializeSessionSeed } from "@/components/session-seed";
import {
	hasNoBoundRecord,
	isPluginRecordBoundPractice,
	slotsConfigured,
	type DispatchJobStatus,
	type JobRecord,
	type GalileoMessage,
	type PluginSessionShape,
	type UserSettings,
} from "@/src/core";

interface SessionKindStatus {
	id: string;
	available: boolean;
	shape?: PluginSessionShape;
	label?: string;
	pluginId?: string;
	pluginName?: string;
	reason?: string;
}

interface ChatApiResponse {
	id: string;
	title: string;
	kind?: string;
	version?: number;
	sessionKindBinding?: unknown;
	settings?: { model?: { provider: string; id: string }; thinkingLevel?: import("@earendil-works/pi-agent-core").ThinkingLevel };
	messages: GalileoMessage[];
	turnInFlight?: boolean;
	turnError?: string | null;
	compacting?: boolean;
	sessionKind?: SessionKindStatus;
	[key: string]: unknown;
}

function toDispatchJobStatus(job: JobRecord): DispatchJobStatus {
	return {
		id: job.id,
		kind: job.kind,
		toolCallId: job.toolCallId,
		status: job.status,
		activity: job.activity,
		createdAt: job.createdAt,
		...(job.error !== undefined ? { error: job.error } : {}),
		...(job.plugin ? { plugin: { label: job.plugin.label, toolName: job.plugin.toolName } } : {}),
	};
}

export function ChatPage() {
	const { id } = useParams<{ id: string }>();
	const [searchParams] = useSearchParams();
	useSwipeGuard(id ? `/chat/${id}` : "");
	const [chat, setChat] = useState<ChatApiResponse | null>(null);
	const [jobs, setJobs] = useState<DispatchJobStatus[]>([]);
	const [record, setRecord] = useState<UserSettings | null>(null);
	const [state, setState] = useState<"loading" | "ready" | "missing">("loading");

	useEffect(() => {
		if (!id) { setState("missing"); return; }
		let cancelled = false;
		Promise.all([
			fetch(`/api/chats/${encodeURIComponent(id)}`).then((response) => response.ok ? response.json() as Promise<ChatApiResponse> : null),
			fetch(`/api/jobs?chatId=${encodeURIComponent(id)}`).then((response) => response.ok ? response.json() as Promise<{ jobs?: JobRecord[] }> : { jobs: [] as JobRecord[] }),
			fetch("/api/settings").then((response) => response.ok ? response.json() as Promise<{ settings?: UserSettings | null }> : null),
		]).then(([chatData, jobsData, settingsData]) => {
			if (cancelled) return;
			if (!chatData) { setState("missing"); return; }
			setChat(chatData);
			setJobs((jobsData.jobs ?? []).map(toDispatchJobStatus));
			setRecord(settingsData?.settings ?? null);
			setState("ready");
		}).catch(() => { if (!cancelled) setState("missing"); });
		return () => { cancelled = true; };
	}, [id]);

	if (state === "loading") return null;
	if (state === "missing" || !chat) {
		return <p className="p-6 text-sm text-muted-foreground">Session not found.</p>;
	}
	const kind = (chat.kind ?? "teach") as "teach" | "practice" | string;
	const sessionKind = chat.sessionKind;
	const strong = record?.models?.strong;
	const seedJson = serializeSessionSeed({
		messages: chat.messages,
		jobs,
		modelDisplay: {
			model: chat.settings?.model ?? strong?.model,
			thinkingLevel: chat.settings?.thinkingLevel ?? strong?.thinkingLevel,
		},
	});
	const chatRecord = chat as unknown as Parameters<typeof hasNoBoundRecord>[0];
	return (
		<ChatFromSeed
			key={chat.id}
			chatId={chat.id}
			title={chat.title}
			kind={kind as never}
			{...(sessionKind && !sessionKind.available && sessionKind.reason ? { initialKindUnavailable: sessionKind.reason } : {})}
			initialShape={sessionKind?.shape ?? (kind === "practice" ? "practice" : "teaching")}
			{...(sessionKind?.available && sessionKind.label ? { initialKindAppearance: { label: sessionKind.label } } : {})}
			pluginRecordBoundPractice={isPluginRecordBoundPractice(chatRecord)}
			hasRecord={kind !== "practice" && !hasNoBoundRecord(chatRecord)}
			seedJson={seedJson}
			{...(chat.turnError ? { initialError: chat.turnError } : {})}
			initialConfigured={slotsConfigured(record?.models)}
			initialPrompt={searchParams.get("prompt") ?? undefined}
			initiallyInFlight={chat.turnInFlight ?? false}
			initiallyCompacting={chat.compacting ?? false}
		/>
	);
}