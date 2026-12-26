import { afterEach, describe, expect, it, vi } from "vitest"
import { packs } from "$src/client/packs"
import type { FinnishDeck } from "$src/deck/compiled"
import { GET } from "$src/pages/decks/fi.json"

const [finnish] = packs
/** Serves the page the build would have written. */
const serve = (respond: (url: string) => Response | Promise<Response>) =>
	vi.stubGlobal("fetch", async (url: string) => respond(url))

afterEach(() => {
	vi.unstubAllGlobals()
})

describe("the Finnish pack", () => {
	it("opens the deck the site serves", async () => {
		serve((url) =>
			url === "/decks/fi.json"
				? GET({} as never)
				: new Response("", { status: 404 }),
		)
		const deck = (await finnish.load()) as FinnishDeck
		expect(deck).toMatchObject({ id: finnish.id, title: finnish.title })
		expect(deck.exercises("kauppa", "listen")[0]).toMatchObject({
			fi: "kauppa",
			audio: expect.stringMatching(/^\/audio\/fi\/.+\.m4a$/),
		})
		const sentence = deck.exercises("kauppa", "cloze")[1]
		expect(deck.explain("kaupassa", sentence)).toMatchObject({ kind: "form" })
	})

	it("fails when the server has no deck, so the home can offer a retry", async () => {
		serve(() => new Response("{}", { status: 500 }))
		await expect(finnish.load()).rejects.toThrow("500")
	})
})

it("starts the app without the deck's sources, or what checks them", async () => {
	// This file has already loaded the app's modules.
	vi.resetModules()
	const buildOnly = ["schema", "compile", "finnish", "audioManifest"]
	for (const name of buildOnly)
		vi.doMock(`$src/deck/${name}`, () => {
			throw new Error(`${name} reached the browser`)
		})
	await expect(import("$src/client/app")).resolves.toHaveProperty("startApp")
	for (const name of buildOnly) vi.doUnmock(`$src/deck/${name}`)
})
