// Touch chrome (T3): two coarse-pointer-only adjustments, installed once
// from SidebarProvider's mount effect. Fine-pointer devices get neither.
//
// 1. data-coarse on <html> keys the 44px tap-target floor in globals.css.
// 2. --galileo-vv-inset tracks the iOS virtual keyboard: when the visual
//    viewport shrinks by more than a toolbar's worth, the composer dock's
//    safe-area padding grows by the difference so the composer stays
//    above the keyboard inside the h-dvh frame. The inset resets to 0
//    when the keyboard closes.

export function installCoarsePointer(win: Window): () => void {
	const mq = win.matchMedia("(pointer: coarse)");
	const apply = () => {
		win.document.documentElement.dataset.coarse = mq.matches ? "true" : "false";
	};
	apply();
	mq.addEventListener("change", apply);
	return () => mq.removeEventListener("change", apply);
}

export function installKeyboardInset(win: Window): () => void {
	const vv = win.visualViewport;
	if (!vv || !win.matchMedia("(pointer: coarse)").matches) return () => {};
	const apply = () => {
		const inset = Math.max(0, win.innerHeight - vv.height);
		win.document.documentElement.style.setProperty("--galileo-vv-inset", inset > 80 ? `${inset}px` : "0px");
	};
	apply();
	vv.addEventListener("resize", apply);
	vv.addEventListener("scroll", apply);
	return () => {
		vv.removeEventListener("resize", apply);
		vv.removeEventListener("scroll", apply);
		win.document.documentElement.style.removeProperty("--galileo-vv-inset");
	};
}
