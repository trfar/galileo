"use client";

/**
 * Edge-swipe for the overlay sidebar drawer (T2). Pointer Events only,
 * touch only. Two gestures:
 * - drawer closed: a horizontal-dominant drag starting on the main
 *   panel (not on a control, field, or horizontally scrolling area)
 *   opens the drawer;
 * - drawer open: a horizontal-dominant drag starting on the drawer or
 *   the scrim closes it.
 * The toggle fires on CLAIM (the first horizontal-dominant move past
 * the claim threshold), not on release: Safari's edge back-swipe can
 * cancel the touch mid-drag (pointercancel) before any release, and
 * a release-only commit lost the gesture every time. A claimed drag
 * still follows the finger via transform (ref + rAF, no React state
 * per move) until release, then restores; the drawer is already in
 * its toggled state, so a cancel can no longer snap it back. The
 * gesture behaves like the tab button: one swipe, one toggle.
 * Commit dispatches the same `galileo:kbd-toggle-sidebar` event as
 * the hamburger and ⌘B, so SidebarProvider's persistence is
 * untouched. No tracking while a modal or menu is active; a second
 * pointer aborts.
 *
 * The knowledge-graph canvas owns its own pan/pinch (d3-zoom, bound
 * on touchstart, which fires before pointerdown). Inside a left-edge
 * strip the canvas yields: touchstart and pointerdown from the strip
 * are stopped before they reach the canvas, so the graph never moves
 * and the drag opens the drawer instead. The strip is tab-only on
 * every overlay page: touchstart there is canceled so Safari never
 * starts its back-swipe peek (pointer events are generated
 * independently, so the drawer drag still runs), and interactive
 * targets keep their touchstart so taps in the strip still work.
 *
 * While overlay mode is active the main panel and drawer get
 * `touch-action: pan-y` (the scrim carries the class in JSX), so
 * horizontal drags stay with Pointer Events instead of being taken
 * over for native scrolling (which fires pointercancel before the
 * claim threshold) while vertical scrolling keeps working.
 */

import { useEffect, useRef } from "react";
import {
	EDGE_ZONE_PX,
	kbdEventForAction,
	swipeShouldClaim,
	swipeStartDirection,
} from "@/src/core";
import { useSidebar } from "./sidebar";
import { useOptionalInteractionLayers } from "./interaction-layers";
import { noteSwipeToggle } from "./swipe-toggle-flag";

const INTERACTIVE = "button, a[href], input, textarea, select, [contenteditable], [role='button'], [role='menuitem'], summary";


/** An ancestor that scrolls horizontally keeps its own drags (code blocks). */
function horizontallyScrollable(target: Element): boolean {
	for (let node: Element | null = target; node && node !== document.body; node = node.parentElement) {
		const overflowX = getComputedStyle(node).overflowX;
		if ((overflowX === "auto" || overflowX === "scroll") && node.scrollWidth > node.clientWidth + 1) return true;
	}
	return false;
}

interface Gesture {
	pointerId: number;
	direction: "open" | "close";
	aside: HTMLElement;
	width: number;
	startX: number;
	startY: number;
	claimed: boolean;
	samples: { t: number; dx: number }[];
	raf: number | null;
}

export function EdgeSwipe() {
	const { overlay, open } = useSidebar();
	const controller = useOptionalInteractionLayers();
	const gesture = useRef<Gesture | null>(null);
	const suppressClickUntil = useRef(0);
	const openRef = useRef(open);
	openRef.current = open;

	useEffect(() => {
		if (!overlay) return;

		// Claim horizontal drags for Pointer Events (see header): without
		// touch-action the browser scrolls horizontally and cancels the
		// gesture before it can claim. The main panel and drawer are
		// always mounted in overlay mode; the scrim carries touch-pan-y
		// in JSX.
		const surfaces: HTMLElement[] = [
			...document.querySelectorAll<HTMLElement>('[data-galileo-panel="main"]'),
			...document.querySelectorAll<HTMLElement>('[data-galileo-panel="sidebar"]'),
		];
		const previous = surfaces.map((el) => ({ el, value: el.style.touchAction }));
		surfaces.forEach((el) => { el.style.touchAction = "pan-y"; });

		const behindLayer = (target: EventTarget | null) => {
			if (controller?.getActiveModal()) return true;
			const layer = controller?.getTopLayerFor(target);
			return !!layer && layer.kind !== "view";
		};

		const restore = (g: Gesture) => {
			if (g.raf !== null) cancelAnimationFrame(g.raf);
			g.aside.style.transition = "";
			g.aside.style.transform = "";
		};

		const end = () => {
			const g = gesture.current;
			if (!g) return;
			gesture.current = null;
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onCancel);
			// A claimed drag must not also land as a click on whatever the
			// drawer slid under the finger (its logo navigates home).
			if (g.claimed) suppressClickUntil.current = Date.now() + 350;
			restore(g);
		};

		const onMove = (e: PointerEvent) => {
			const g = gesture.current;
			if (!g || e.pointerId !== g.pointerId) return;
			const dx = e.clientX - g.startX;
			const dy = e.clientY - g.startY;
			g.samples.push({ t: e.timeStamp, dx });
			if (g.samples.length > 5) g.samples.shift();
			if (!g.claimed) {
				if (!swipeShouldClaim(dx, dy)) return;
				g.claimed = true;
				g.aside.style.transition = "none";
				// Toggle now, not on release: Safari's edge gesture can
				// cancel the touch before any pointerup. The transform
				// keeps following the finger until release, then the
				// drawer settles in its toggled state.
				noteSwipeToggle();
				window.dispatchEvent(new CustomEvent(kbdEventForAction("toggle-sidebar")));
			}
			if (g.raf !== null) return;
			g.raf = requestAnimationFrame(() => {
				g.raf = null;
				const current = gesture.current;
				if (!current || current !== g) return;
				const liveDx = current.samples[current.samples.length - 1]?.dx ?? 0;
				current.aside.style.transform = current.direction === "open"
					? `translateX(${Math.max(-current.width, Math.min(0, -current.width + liveDx))}px)`
					: `translateX(${Math.min(0, liveDx)}px)`;
			});
		};

		const onUp = (e: PointerEvent) => {
			if (gesture.current?.pointerId === e.pointerId) end();
		};

		const onCancel = (e: PointerEvent) => {
			if (gesture.current?.pointerId === e.pointerId) end();
		};

		const onDown = (e: PointerEvent) => {
			if (gesture.current) { end(); return; } // second pointer aborts
			if (behindLayer(e.target)) return;
			const aside = document.querySelector<HTMLElement>('[data-galileo-panel="sidebar"]');
			if (!aside) return;
			const target = e.target as Element | null;
			const direction = swipeStartDirection({
				pointerType: e.pointerType,
				isOpen: openRef.current,
				targetIsSidebar: !!aside.contains(target),
				targetIsScrim: !!target?.closest?.("[data-galileo-scrim]"),
				targetIsMain: !!target?.closest?.('[data-galileo-panel="main"]'),
				targetIsCanvas: !!target?.closest?.("canvas"),
				targetIsChrome: !!target?.closest?.("[data-graph-right-chrome]"),
				targetIsInteractive: !!target?.closest?.(INTERACTIVE),
				targetIsHorizontallyScrollable: !!target && horizontallyScrollable(target),
				clientX: e.clientX,
			});
			if (!direction) return;
			// Inside the edge strip the graph is inert: keep d3-zoom
			// (touchstart is stopped separately) out of this press too.
			if (!openRef.current && target?.closest?.("canvas")) e.stopPropagation();
			gesture.current = {
				pointerId: e.pointerId,
				direction,
				aside,
				width: aside.getBoundingClientRect().width,
				startX: e.clientX,
				startY: e.clientY,
				claimed: false,
				samples: [{ t: e.timeStamp, dx: 0 }],
				raf: null,
			};
			window.addEventListener("pointermove", onMove);
			window.addEventListener("pointerup", onUp);
			window.addEventListener("pointercancel", onCancel);
		};

		// The left strip is tab-only. Cancel touchstart here so Safari
		// never starts its back-swipe peek (the history trap in
		// useSwipeGuard is only a backstop): pointer events are
		// generated independently, so EdgeSwipe's pointerdown drag
		// still runs. Interactive targets keep their touchstart (and
		// their click) — the header toggle and transcript links in
		// the strip still work.
		const onTouchStart = (e: TouchEvent) => {
			if (openRef.current) return;
			const touch = e.touches[0];
			const target = e.target as Element | null;
			if (!touch || !target || touch.clientX > EDGE_ZONE_PX) return;
			if (target.closest?.(INTERACTIVE)) return;
			e.preventDefault();
			// d3-zoom binds touchstart, which fires before pointerdown,
			// so the canvas strip must be stopped here too or the
			// graph pans before the pointerdown handler ever runs.
			if (target.closest?.("canvas")) e.stopPropagation();
		};

		window.addEventListener("pointerdown", onDown, true);
		window.addEventListener("touchstart", onTouchStart, { capture: true, passive: false });
		// Swallow the click that follows a claimed drawer drag (see end()).
		const suppressClick = (e: MouseEvent) => {
			if (Date.now() < suppressClickUntil.current) {
				e.stopPropagation();
				e.preventDefault();
			}
		};
		window.addEventListener("click", suppressClick, true);
		return () => {
			window.removeEventListener("pointerdown", onDown, true);
			window.removeEventListener("touchstart", onTouchStart, { capture: true, passive: false });
			window.removeEventListener("click", suppressClick, true);
			previous.forEach(({ el, value }) => { el.style.touchAction = value; });
			if (gesture.current) {
				restore(gesture.current);
				gesture.current = null;
			}
		};
	}, [overlay, controller]);

	return null;
}
