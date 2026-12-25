// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest"
import { createPlayer, type Sound } from "$src/client/audio"

/** An audio element whose `play` is decided by the test. */
function fakeElement(play: () => Promise<void> = async () => {}) {
	const element = new EventTarget() as EventTarget & {
		src: string
		play: () => Promise<void>
		pause: () => void
	}
	return Object.assign(element, { src: "", play: vi.fn(play), pause: vi.fn() })
}

function playerWith({
	play,
	load = async (url: string) => `blob:${url}`,
}: {
	play?: () => Promise<void>
	load?: (url: string) => Promise<string>
} = {}) {
	const element = fakeElement(play)
	const sounds: Sound[] = []
	const loading = vi.fn(load)
	const player = createPlayer({
		onChange: (sound) => void sounds.push(sound),
		element: element as unknown as HTMLAudioElement,
		load: loading,
	})
	return { player, element, sounds, loading }
}

describe("createPlayer", () => {
	it("plays a preloaded clip, then rests when it ends", async () => {
		const { player, element, sounds, loading } = playerWith()
		player.preload(["/a.m4a", "/b.m4a"])
		await player.play("/a.m4a")
		expect(loading).toHaveBeenCalledTimes(2)
		expect(element.src).toBe("blob:/a.m4a")
		element.dispatchEvent(new Event("ended"))
		expect(sounds).toEqual(["playing", "idle"])
	})

	it("fails on a missing clip, and fetches it again on the next try", async () => {
		let missing = true
		const { player, sounds } = playerWith({
			load: async (url) => {
				if (missing) throw new Error("404")
				return url
			},
		})
		player.preload(["/a.m4a"])
		await player.play("/a.m4a")
		expect(player.sound).toBe("failed")
		missing = false
		await player.play("/a.m4a")
		expect(sounds).toEqual(["failed", "idle", "playing"])
	})

	it("gets past a missing clip that the browser has kept", async () => {
		vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) =>
			init?.cache === "reload"
				? new Response("clip")
				: new Response(null, { status: 404 }),
		)
		const element = fakeElement()
		const player = createPlayer({
			onChange: () => {},
			element: element as unknown as HTMLAudioElement,
		})
		await player.play("/a.m4a")
		vi.unstubAllGlobals()
		expect(player.sound).toBe("playing")
		expect(element.src).toMatch(/^blob:/)
	})

	it("keeps the play button when the browser refuses to start by itself", async () => {
		const { player } = playerWith({
			play: () =>
				Promise.reject(new DOMException("gesture", "NotAllowedError")),
		})
		await player.play("/a.m4a")
		expect(player.sound).toBe("idle")
	})

	it("never lets a slow clip play over the next card", async () => {
		const slow = Promise.withResolvers<string>()
		const { player, element } = playerWith({
			load: async (url) => (url === "/slow.m4a" ? slow.promise : url),
		})
		const first = player.play("/slow.m4a")
		await player.play("/next.m4a")
		slow.resolve("/slow.m4a")
		await first
		expect(element.src).toBe("/next.m4a")

		const late = player.play("/next.m4a")
		player.stop()
		await late
		expect(player.sound).toBe("idle")
	})
})
