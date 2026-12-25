/**
 * Lets the client finish what an event started. It waits on storage and a
 * stubbed server, never on a clock, so the wait counts turns of the event loop:
 * one in milliseconds runs out on a busy machine.
 */
export async function settle(): Promise<void> {
	for (let turn = 0; turn < 100; turn++) {
		await new Promise((resolve) => setImmediate(resolve))
	}
}
