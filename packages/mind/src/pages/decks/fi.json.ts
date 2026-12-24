import type { APIRoute } from "astro"
import { audioManifestSchema } from "$src/deck/audioManifest"
import { compileDeck } from "$src/deck/compile"
import { finnishSources } from "$src/deck/finnish"
import attestation from "../../../data/fi/attestation.generated.json"
import manifest from "../../../data/fi/audio.generated.json"

/** Written once, by the build: a mistake in the deck stops the build here. */
export const GET: APIRoute = () =>
	Response.json(
		compileDeck(
			"fi",
			finnishSources,
			audioManifestSchema.parse(manifest),
			attestation.tokens,
		),
	)
