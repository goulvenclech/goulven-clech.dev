/**
 * Lets the client finish what an event started. It waits on storage and a
 * stubbed server, never on a clock, so the wait counts turns of the event loop:
 * one in milliseconds runs out on a busy machine. `memoryWorker` hashes on other
 * threads, which no count of turns waits for: hand its `requests` over too.
 */
export async function settle(
	requests: readonly Promise<Response>[] = [],
): Promise<void> {
	let answered: number
	do {
		answered = requests.length
		await Promise.all(requests)
		for (let turn = 0; turn < 100; turn++) {
			await new Promise((resolve) => setImmediate(resolve))
		}
	} while (requests.length > answered)
}
