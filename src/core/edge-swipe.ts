/**
 * Edge-swipe decision math for the overlay sidebar drawer (T2). Pure and
 * DOM-free so the thresholds are unit-testable; components/edge-swipe.tsx
 * owns the Pointer Events plumbing and applies the decisions.
 *
 * Open: a horizontal-dominant drag starting in the left edge zone.
 * Close: a horizontal-dominant drag starting on the open drawer itself.
 * A claimed drag follows the finger; release commits past a distance or
 * velocity threshold, otherwise the drawer snaps back.
 */

export const SWIPE_EDGE_PX = 24;
export const SWIPE_CLAIM_PX = 12;
export const SWIPE_CLAIM_RATIO = 1.5;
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
