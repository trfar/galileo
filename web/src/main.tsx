import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router";
import "@fontsource-variable/jetbrains-mono";
import "@fontsource-variable/source-sans-3";
import "katex/dist/katex.min.css";
import "./globals.css";
import { AppShell, SidebarProvider } from "@/components/sidebar";
import { ActivityProvider } from "@/components/activity-dock";
import { ServerEventsProvider } from "@/components/server-events";
import { AppearanceProvider } from "@/components/settings/appearance";
import { PluginsProvider } from "@/components/plugins";
import { DEFAULT_THEME, type AppearanceSettings, type Theme } from "@/src/core";
import { ChatPage } from "./pages/ChatPage";
import { HomePage } from "./pages/HomePage";
import { NewSessionPage } from "./pages/NewSessionPage";
import { PluginPage } from "./pages/PluginPage";

declare global {
	interface Window {
		__LH_THEME_BOOT__?: { appearance?: AppearanceSettings | null; theme: Theme };
	}
}

const boot = window.__LH_THEME_BOOT__;

createRoot(document.getElementById("root")!).render(
	<StrictMode>
		<BrowserRouter>
			<ServerEventsProvider>
				<PluginsProvider>
					<AppearanceProvider initialAppearance={boot?.appearance ?? undefined} initialTheme={boot?.theme ?? DEFAULT_THEME}>
						<SidebarProvider>
							<ActivityProvider>
								<AppShell>
									<Routes>
										<Route path="/" element={<HomePage />} />
										<Route path="/chat/new" element={<NewSessionPage />} />
										<Route path="/chat/:id" element={<ChatPage />} />
										<Route path="/plugins/:pluginId/:viewId" element={<PluginPage />} />
										<Route path="/settings" element={<Navigate to="/chat/new" replace />} />
										<Route path="*" element={<Navigate to="/" replace />} />
									</Routes>
								</AppShell>
							</ActivityProvider>
						</SidebarProvider>
					</AppearanceProvider>
				</PluginsProvider>
			</ServerEventsProvider>
		</BrowserRouter>
	</StrictMode>,
);