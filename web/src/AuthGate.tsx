import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { Navigate, useLocation } from "react-router";

export interface CurrentUser {
	id: string;
	username: string;
	role: string;
	createdAt: string;
}

const AuthContext = createContext<{ user: CurrentUser | null; refresh: () => Promise<void>; logout: () => Promise<void> }>({ user: null, refresh: async () => {}, logout: async () => {} });

export function useAuth() {
	return useContext(AuthContext);
}

/** Gates the app behind a session. /login renders without a session;
 * every other route redirects there (with `next`) when /api/auth/me 401s.
 * A remembered session cookie silently restores the user on reload. */
export function AuthGate({ children }: { children: ReactNode }) {
	const location = useLocation();
	const [user, setUser] = useState<CurrentUser | null>(null);
	const [checked, setChecked] = useState(false);

	const refresh = async () => {
		try {
			const response = await fetch("/api/auth/me");
			if (response.ok) {
				const data = (await response.json()) as { user: CurrentUser };
				setUser(data.user);
			} else {
				setUser(null);
			}
		} catch {
			setUser(null);
		} finally {
			setChecked(true);
		}
	};

	const logout = async () => {
		try { await fetch("/api/auth/login", { method: "DELETE" }); } catch { /* session already gone */ }
		setUser(null);
		setChecked(true);
	};

	useEffect(() => { void refresh(); }, []);

	if (!checked) return null;
	if (!user && location.pathname !== "/login") {
		return <Navigate to={`/login?next=${encodeURIComponent(location.pathname + location.search)}`} replace />;
	}
	if (user && location.pathname === "/login") {
		return <Navigate to="/" replace />;
	}
	return <AuthContext.Provider value={{ user, refresh, logout }}>{children}</AuthContext.Provider>;
}