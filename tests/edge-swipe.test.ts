import assert from "node:assert/strict";
import { test } from "node:test";
import {
	EDGE_ZONE_PX,
	swipeShouldClaim,
	swipeStartDirection,
	type SwipeStartInput,
} from "../src/core/edge-swipe.ts";

const base: SwipeStartInput = {
	pointerType: "touch",
	isOpen: false,
	targetIsSidebar: false,
	targetIsScrim: false,
	targetIsMain: true,
	targetIsCanvas: false,
	targetIsChrome: false,
	targetIsInteractive: false,
	targetIsHorizontallyScrollable: false,
	clientX: 200,
};

test("edge strip: canvas touches at or inside the strip open the drawer", () => {
	assert.equal(swipeStartDirection({ ...base, targetIsCanvas: true, clientX: 0 }), "open");
	assert.equal(swipeStartDirection({ ...base, targetIsCanvas: true, clientX: EDGE_ZONE_PX }), "open");
});

test("edge strip: canvas touches past the strip pan the graph", () => {
	assert.equal(swipeStartDirection({ ...base, targetIsCanvas: true, clientX: EDGE_ZONE_PX + 1 }), null);
	assert.equal(swipeStartDirection({ ...base, targetIsCanvas: true, clientX: 300 }), null);
});

test("edge strip: non-canvas main-panel touches open the drawer anywhere", () => {
	assert.equal(swipeStartDirection({ ...base, clientX: 200 }), "open");
	assert.equal(swipeStartDirection({ ...base, clientX: 10 }), "open");
});

test("open drawer: sidebar and scrim touches close, main-panel touches do nothing", () => {
	assert.equal(swipeStartDirection({ ...base, isOpen: true, targetIsSidebar: true }), "close");
	assert.equal(swipeStartDirection({ ...base, isOpen: true, targetIsScrim: true }), "close");
	assert.equal(swipeStartDirection({ ...base, isOpen: true }), null);
});

test("closed drawer: controls, chrome, scrollers and off-panel touches are excluded", () => {
	assert.equal(swipeStartDirection({ ...base, targetIsInteractive: true }), null);
	assert.equal(swipeStartDirection({ ...base, targetIsChrome: true }), null);
	assert.equal(swipeStartDirection({ ...base, targetIsHorizontallyScrollable: true }), null);
	assert.equal(swipeStartDirection({ ...base, targetIsMain: false }), null);
});

test("non-touch pointers never start a drawer gesture", () => {
	assert.equal(swipeStartDirection({ ...base, pointerType: "mouse" }), null);
	assert.equal(swipeStartDirection({ ...base, pointerType: "pen", isOpen: true, targetIsSidebar: true }), null);
});

test("claim: horizontal-dominant drags past the threshold claim, vertical ones do not", () => {
	assert.equal(swipeShouldClaim(11, 0), true);
	assert.equal(swipeShouldClaim(-11, 0), true);
	assert.equal(swipeShouldClaim(10, 0), false);
	assert.equal(swipeShouldClaim(20, 20), false);
	assert.equal(swipeShouldClaim(0, 30), false);
});
