import { z } from "zod"

/**
 * `data/<deck>/audio.generated.json`, written by the audio pipeline. Clips
 * are keyed by the exact Finnish text they speak; a sentence is keyed by its
 * plain form (see `parseCloze`).
 */
export const audioManifestSchema = z.strictObject({
	voice: z.string().min(1),
	/** Text → file name under `/audio/<deck>/`, named by content hash. */
	clips: z.record(z.string().min(1), z.string().regex(/^[0-9a-f]{16}\.m4a$/)),
})

export type AudioManifest = z.infer<typeof audioManifestSchema>

export const audioUrl = (deck: string, file: string): string =>
	`/audio/${deck}/${file}`
