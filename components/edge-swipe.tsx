"use client";

/**
 * Edge-swipe for the overlay sidebar drawer (T2). Pointer Events only,
 * touch only. Two gestures:
 * - drawer closed: a horizontal-dominant drag starting in the left edge
 *   zone slides the drawer in;
 * - drawer open: a horizontal-dominant drag starting on the drawer slides
 *   it out.
 * A claimed drag follows the finger via transform (ref + rAF, no React
 * state per move); release commits past a distance/velocity threshold,
 * otherwise the drawer's CSS transition snaps it back. Commit dispatches
 * the same `galileo:kbd-toggle-sidebar` event as the hamburger and ⌘B, so
 * SidebarProvider's persistence is untouched. No tracking while a modal
 * or menu is active; a second pointer or pointercancel aborts.
 *
 * No edge strip element: a strip would steal taps from the header's
 * leftmost button. If the browser takes over the gesture for scrolling
 * it fires pointercancel, which aborts cleanly.
 */

import { useEffect, useRef } from "react";
import {
	kbdEventForAction,
	SWIPE_EDGE_PX,
	swipeShouldClaim,
	swipeShouldCommit,
} from "@/src/core";
import { useSidebar } from "./sidebar";
import { useOptionalInteractionLayers } from "./interaction-layers";

const INTERACTIVE = "button, a[href], input, textarea, select, [contenteditable], [role='button'], [role='menuitem'], summary";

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

	useEffect(() => {
		if (!overlay) return;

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

		const end = (commit: boolean) => {
			const g = gesture.current;
			if (!g) return;
			gesture.current = null;
			window.removeEventListener("pointermove", onMove);
			window.removeEventListener("pointerup", onUp);
			window.removeEventListener("pointercancel", onCancel);
			restore(g);
			if (commit && g.claimed) {
				const first = g.samples[0];
				const last = g.samples[g.samples.length - 1];
				const velocity = first && last && last.t > first.t ? (last.dx - first.dx) / (last.t - first.t) : 0;
				const dx = last?.dx ?? 0;
				if (swipeShouldCommit(dx, velocity, g.direction)) {
					window.dispatchEvent(new CustomEvent(kbdEventForAction("toggle-sidebar")));
				}
			}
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
			if (gesture.current?.pointerId === e.pointerId) end(true);
		};

		const onCancel = (e: PointerEvent) => {
			if (gesture.current?.pointerId === e.pointerId) end(false);
		};

		const onDown = (e: PointerEvent) => {
			if (e.pointerType !== "touch") return;
			if (gesture.current) { end(false); return; } // second pointer aborts
			if (behindLayer(e.target)) return;
			const aside = document.querySelector<HTMLElement>('[data-galileo-panel="sidebar"]');
			if (!aside) return;
			let direction: "open" | "close" | null = null;
			if (open) {
				if (!aside.contains(e.target as Node)) return;
				direction = "close";
			} else {
				if (e.clientX > SWIPE_EDGE_PX) return;
				const target = e.target as Element | null;
				if (target?.closest?.(INTERACTIVE)) return;
				direction = "open";
			}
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

		window.addEventListener("pointerdown", onDown, true);
		return () => {
			window.removeEventListener("pointerdown", onDown, true);
			if (gesture.current) {
				restore(gesture.current);
				gesture.current = null;
			}
		};
	}, [overlay, open, controller]);

	return null;
}
