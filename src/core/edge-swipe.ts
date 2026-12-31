/**
 * Edge-swipe decision math for the overlay sidebar drawer (T2). Pure and
 * DOM-free so the thresholds are unit-testable; components/edge-swipe.tsx
 * owns the Pointer Events plumbing and applies the decisions.
 *
 * Open: a horizontal-dominant drag starting anywhere on the main panel.
 * Close: a horizontal-dominant drag starting on the open drawer or its scrim.
 * A claimed drag follows the finger; release commits past a distance or
 * velocity threshold, otherwise the drawer snaps back.
 */

export const SWIPE_CLAIM_PX = 10;
export const SWIPE_CLAIM_RATIO = 1.0;
export const SWIPE_COMMIT_PX = 80;
export const SWIPE_COMMIT_VELOCITY = 0.5; // px per ms

/** True once the drag is clearly horizontal, past the claim distance. */
export function swipeShouldClaim(dx: number, dy: number): boolean {
	return Math.abs(dx) > SWIPE_CLAIM_PX && Math.abs(dx) > SWIPE_CLAIM_RATIO * Math.abs(dy);
}

/** True when a claimed drag should open/close the drawer on release. */
export function swipeShouldCommit(dx: number, velocity: number, direction: "open" | "close"): boolean {
	if (direction === "open") return dx > SWIPE_COMMIT_PX || velocity > SWIPE_COMMIT_VELOCITY;
	return dx < -SWIPE_COMMIT_PX || velocity < -SWIPE_COMMIT_VELOCITY;
}

/** Left-edge strip (px) where the graph canvas yields to the drawer:
 *  a touch starting this close to the screen's left edge opens the
 *  vertical tab instead of panning the graph. */
export const EDGE_ZONE_PX = 48;

/** Where a touch landed, reduced to the facts the start decision
 *  needs. The DOM checks (behindLayer, closest()) live in the
 *  component; this function owns the policy. */
export interface SwipeStartInput {
	pointerType: string;
	isOpen: boolean;
	targetIsSidebar: boolean;
	targetIsScrim: boolean;
	targetIsMain: boolean;
	targetIsCanvas: boolean;
	targetIsChrome: boolean;
	targetIsInteractive: boolean;
	targetIsHorizontallyScrollable: boolean;
	clientX: number;
}

/** Which drawer gesture (if any) a touch press starts. Pure so the
 *  graph edge-strip rule and the drawer/scrim rules are unit-testable
 *  without a DOM. */
export function swipeStartDirection(input: SwipeStartInput): "open" | "close" | null {
	if (input.pointerType !== "touch") return null;
	if (input.isOpen) {
		return input.targetIsSidebar || input.targetIsScrim ? "close" : null;
	}
	if (!input.targetIsMain) return null;
	// The canvas owns its own pan/pinch (d3-zoom) outside the strip.
	if (input.targetIsCanvas && input.clientX > EDGE_ZONE_PX) return null;
	if (input.targetIsChrome) return null;
	if (input.targetIsInteractive || input.targetIsHorizontallyScrollable) return null;
	return "open";
}
