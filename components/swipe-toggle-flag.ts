/** Coordination between EdgeSwipe's claim-time toggle and the session
 *  popstate guard (web/src/pages/ChatPage.tsx): a swipe that Safari's
 *  edge gesture also turns into a back navigation must toggle the
 *  drawer exactly once. EdgeSwipe notes its toggle; the popstate
 *  handler skips its own open when one landed just before. */
let lastToggleAt = 0;

export function noteSwipeToggle() {
	lastToggleAt = Date.now();
}

export function recentSwipeToggle(windowMs = 600) {
	return Date.now() - lastToggleAt < windowMs;
}
