import { useLocation, useNavigate } from "react-router";

export function usePathname(): string {
	try {
		return useLocation().pathname;
	} catch {
		return typeof window !== "undefined" ? window.location.pathname : "/";
	}
}

export function useRouter() {
	try {
		const navigate = useNavigate();
		return {
			push: (href: string) => navigate(href),
			replace: (href: string) => navigate(href, { replace: true }),
			back: () => navigate(-1),
			forward: () => navigate(1),
			refresh: () => navigate(0),
		};
	} catch {
		return {
			push: (href: string) => { if (typeof window !== "undefined") window.location.assign(href); },
			replace: (href: string) => { if (typeof window !== "undefined") window.location.replace(href); },
			back: () => { if (typeof window !== "undefined") window.history.back(); },
			forward: () => { if (typeof window !== "undefined") window.history.forward(); },
			refresh: () => { if (typeof window !== "undefined") window.location.reload(); },
		};
	}
}
