import type { GalileoMessage } from "./native-messages.ts";
import type { GalileoViewMessage, GalileoViewPart } from "./view.ts";

/** Private projection bookkeeping. It never follows projected objects across
 * a detached session view, a serialization boundary, or the plugin SDK. */
interface TranscriptViewSource {
	readonly message: GalileoMessage;
	readonly messageIndex: number;
	readonly contentIndex?: number;
}
const sources = new WeakMap<GalileoViewMessage | GalileoViewPart, TranscriptViewSource>();
const provisional = new WeakMap<GalileoMessage, number>();
let provisionalSerial = 0;

export function provisionalTranscriptSource(message: GalileoMessage): number {
	let generation = provisional.get(message);
	if (generation === undefined) {
		generation = ++provisionalSerial;
		provisional.set(message, generation);
	}
	return generation;
}

/** A start/end update replaces bytes, not the live occurrence. Only the
 * session model, which owns the wire slot, may carry its generation forward. */
export function continueTranscriptSource(previous: GalileoMessage, update: GalileoMessage) {
	provisional.set(update, provisionalTranscriptSource(previous));
}

export function transcriptViewSource(view: GalileoViewMessage | GalileoViewPart) {
	return sources.get(view);
}

export function withTranscriptViewSource<T extends GalileoViewMessage | GalileoViewPart>(view: T, message: GalileoMessage, messageIndex: number, contentIndex?: number): T {
	sources.set(view, { message, messageIndex, contentIndex });
	return view;
}
