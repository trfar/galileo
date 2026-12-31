import { useEffect, useRef } from "react";
import { kbdEventForAction } from "@/src/core";
import { useSidebar } from "./sidebar";
import { recentSwipeToggle } from "./swipe-toggle-flag";

/** Keeps a left swipe from leaving a lesson page. Safari's edge
 *  back-swipe fires on the same left-edge rightward gesture that
 *  opens the drawer, so two layers guard it:
 *  - a history trap: a duplicate entry is pushed on mount, and a
 *    popstate that lands on this same path re-pushes it and opens
 *    the tab instead of navigating away;
 *  - an edge-zone touchmove preventer: horizontal-dominant moves
 *    starting within the left strip are cancelled, so the browser
 *    never gets a scroll gesture to interpret as a back-swipe.
 *  A swipe therefore only ever activates the vertical tab; the
 *  logo in the tab is the only way back to the graph. Mobile only
 *  (viewport < 928px, read directly so mount timing never matters);
 *  desktop history is untouched. */
const MOBILE_QUERY = "(max-width: 927.98px)";
const EDGE_ZONE_PX = 32;

export function useSwipeGuard(pathname: string) {
	const { open } = useSidebar();
	const openRef = useRef(open);
	openRef.current = open;
	const guardPathRef = useRef<string | null>(null);

	useEffect(() => {
		if (!pathname) return;
		const mq = window.matchMedia(MOBILE_QUERY);
		const pushGuard = () => {
			if (!mq.matches) return;
			guardPathRef.current = pathname;
			window.history.pushState(null, "", window.location.href);
		};
		pushGuard();
		const onPop = () => {
			if (window.location.pathname !== pathname || !mq.matches) return; // real navigation
			pushGuard();
			if (!openRef.current && !recentSwipeToggle()) {
				window.dispatchEvent(new CustomEvent(kbdEventForAction("toggle-sidebar")));
			}
		};
		const onShow = (e: PageTransitionEvent) => {
			if (e.persisted) pushGuard();
		};
		window.addEventListener("popstate", onPop);
		window.addEventListener("pageshow", onShow);
		return () => {
			window.removeEventListener("popstate", onPop);
			window.removeEventListener("pageshow", onShow);
		};
	}, [pathname]);

	useEffect(() => {
		if (!pathname) return;
		const mq = window.matchMedia(MOBILE_QUERY);
		let startX = 0;
		let startY = 0;
		let active = false;
		const onStart = (e: TouchEvent) => {
			const touch = e.touches[0];
			active = !!touch && mq.matches && touch.clientX <= EDGE_ZONE_PX;
			if (active && touch) {
				startX = touch.clientX;
				startY = touch.clientY;
			}
		};
		const onMove = (e: TouchEvent) => {
			if (!active) return;
			const touch = e.touches[0];
			if (!touch) return;
			const dx = touch.clientX - startX;
			const dy = touch.clientY - startY;
			if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy)) e.preventDefault();
		};
		const onEnd = () => { active = false; };
		window.addEventListener("touchstart", onStart, { capture: true, passive: true });
		window.addEventListener("touchmove", onMove, { capture: true, passive: false });
		window.addEventListener("touchend", onEnd, { capture: true });
		window.addEventListener("touchcancel", onEnd, { capture: true });
		return () => {
			window.removeEventListener("touchstart", onStart, { capture: true });
			window.removeEventListener("touchmove", onMove, { capture: true });
			window.removeEventListener("touchend", onEnd, { capture: true });
			window.removeEventListener("touchcancel", onEnd, { capture: true });
		};
	}, [pathname]);
}
