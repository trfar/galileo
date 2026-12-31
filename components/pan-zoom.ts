/**
 * Shared pan/zoom viewport math — the "fit floor" semantics harvested from
 * the plan popup (plan-graph rounds 2–4) so the session overlays (the plan
 * focus, the mermaid focus) run the SAME geometry: fully zoomed out IS the
 * fit (whichever axis binds), panning locks at the floor (nothing to move),
 * wheel zooms to the cursor. Pure on purpose: the overlays are render-tested
 * in static markup (no live pointer events), so the math lives here where
 * tests can pin it (tests/pan-zoom.test.ts).
 */

/** Zoom ceiling for every surface that uses this math (raised 2×→4× for
 *  reading node titles closely, owner, plan-graph round 3). */
export const ZOOM_MAX = 4;
/** Viewport breathing room subtracted by the fit. */
export const FIT_PAD = 16;
/** The fit never zooms IN past this — a tiny diagram must not blow up. */
export const FIT_ZOOM_MAX = 1.5;

/** A pan/zoom viewport state (translate + scale; origin top-left). */
export interface Viewport {
	zoom: number;
	x: number;
	y: number;
}

/** The fit zoom for a box in a viewport: never below a true fit (the old
 *  0.15 floor could sit ABOVE the fit for wide graphs — the epsilon only
 *  guards degenerate viewports), never above FIT_ZOOM_MAX. Pure. */
export function fitZoomFor(box: { w: number; h: number }, viewport: { w: number; h: number }): number {
	if (!viewport.w || !viewport.h || box.w === 0) return 1;
	return Math.max(0.02, Math.min((viewport.w - FIT_PAD) / box.w, (viewport.h - FIT_PAD) / box.h, FIT_ZOOM_MAX));
}

/** Centers a box (at the given zoom) in the viewport. Pure. */
export function fitGraphView(box: { w: number; h: number }, viewport: { w: number; h: number }, zoom: number): Viewport {
	return { zoom, x: (viewport.w - box.w * zoom) / 2, y: (viewport.h - box.h * zoom) / 2 };
}

/** A point in viewport coordinates. */
export interface Point {
	x: number;
	y: number;
}

/** Distance between two pinch pointers. Pure. */
export function pinchDistance(a: Point, b: Point): number {
	return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Midpoint between two pinch pointers. Pure. */
export function pinchMidpoint(a: Point, b: Point): Point {
	return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
}

/** One pinch sample: pointer separation and midpoint, viewport-relative. */
export interface PinchState {
	dist: number;
	mid: Point;
}

/** A pinch gesture: scale by the separation ratio around the previous
 *  midpoint, then pan by the midpoint's movement. At the floor the view
 *  re-fits + re-centers (the fit IS the floor, as in zoomedGraphView).
 *  Pure. */
export function pinchedGraphView(
	view: Viewport,
	prev: PinchState,
	next: PinchState,
	floor: number,
	box: { w: number; h: number },
	viewport: { w: number; h: number },
): Viewport {
	if (prev.dist <= 0 || next.dist <= 0) return view;
	const zoomed = zoomedGraphView(view, next.dist / prev.dist, floor, prev.mid, box, viewport);
	if (zoomed.zoom <= floor + 1e-9) return zoomed;
	return { ...zoomed, x: zoomed.x + (next.mid.x - prev.mid.x), y: zoomed.y + (next.mid.y - prev.mid.y) };
}

/** Double-tap toggle: at the fit, zoom in 2.5× (capped) around the tap;
 *  above the fit, return to the fit. Pure. */
export function doubleTapZoom(
	view: Viewport,
	fitZoom: number,
	focus: Point,
	box: { w: number; h: number },
	viewport: { w: number; h: number },
): Viewport {
	const target = view.zoom <= fitZoom + 1e-9 ? Math.min(ZOOM_MAX, fitZoom * 2.5) : fitZoom;
	return zoomedGraphView(view, target / view.zoom, fitZoom, focus, box, viewport);
}
/** Zoom by `factor` keeping `focus` (viewport coordinates) visually fixed,
 *  clamped to [floor, ZOOM_MAX]. At the floor the view re-fits + RE-CENTERS
 *  (the fit IS the floor — a locked view there has nothing to move). Pure. */
export function zoomedGraphView(
	view: Viewport,
	factor: number,
	floor: number,
	focus: { x: number; y: number },
	box: { w: number; h: number },
	viewport: { w: number; h: number },
): Viewport {
	const zoom = Math.min(Math.max(view.zoom * factor, floor), ZOOM_MAX);
	if (zoom === view.zoom) return view;
	if (zoom <= floor) return fitGraphView(box, viewport, floor);
	const k = zoom / view.zoom;
	return { zoom, x: focus.x - (focus.x - view.x) * k, y: focus.y - (focus.y - view.y) * k };
}
