import { useParams } from "react-router";
import { PluginViewScreen } from "@/components/plugin-view";

export function PluginPage() {
	const { pluginId, viewId } = useParams<{ pluginId: string; viewId: string }>();
	if (!pluginId || !viewId) return null;
	return <PluginViewScreen pluginId={pluginId} viewId={viewId} />;
}