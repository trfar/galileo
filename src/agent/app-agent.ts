import { Agent, type AgentOptions } from "@earendil-works/pi-agent-core";

/** Construct the runtime before binding application observers or queue owners.
 * All providers use Pi's own loop and subscription semantics. */
export function createAppAgent(options: AgentOptions): Agent {
	return new Agent(options);
}
