import { describe, expect, it } from "vitest"
import { clipFile } from "../scripts/audio/clip"
import {
	formatRecords,
	manifestOf,
	overridesSchema,
	parseRecords,
	type ClipRecord,
} from "../scripts/audio/records"
import overrides from "../scripts/audio/overrides.fi.json"
import manifestJson from "../data/fi/audio.generated.json"
import { audioManifestSchema } from "$src/deck/audioManifest"

const VOICE = "fi_FI-harri-medium"

const record = (text: string, over: Partial<ClipRecord> = {}): ClipRecord => ({
	file: clipFile(VOICE, text),
	text,
	spoken: text,
	sha256: "0".repeat(64),
	attempt: 0,
	ms: 800,
	misread: [],
	mistimed: [],
	margin: 12.5,
	neighbour: "",
	ctc: text,
	whisper: text,
	agreement: 2,
	passed: true,
	...over,
})

describe("clipFile", () => {
	it("never changes for a voice and a text, or every clip would be orphaned", () => {
		expect(clipFile(VOICE, "tuuli")).toBe("1622274652f29598.m4a")
		expect(clipFile(VOICE, "Hyvää yötä!")).toBe("0549b28a04e70379.m4a")
	})

	it("tells apart texts that differ by a length, a case or a voice", () => {
		const names = [
			clipFile(VOICE, "tuli"),
			clipFile(VOICE, "tuuli"),
			clipFile(VOICE, "Tuli"),
			clipFile("another-voice", "tuli"),
		]
		expect(new Set(names).size).toBe(names.length)
	})
})

describe("manifestOf", () => {
	it("lists clips that passed and clips accepted by hand, in a stable order", () => {
		const manifest = manifestOf(VOICE, [
			record("tuuli"),
			record("bussi", { passed: false, accepted: "heard as pussi" }),
			record("valo", { passed: false }),
			record("kala"),
		])
		expect(Object.keys(manifest.clips)).toEqual(["bussi", "kala", "tuuli"])
		expect(audioManifestSchema.parse(manifest)).toEqual(manifest)
	})
})

describe("the screen records", () => {
	it("survive a round trip through the file, sorted by text", () => {
		const [b, a] = [record("tuuli"), record("Mitä kuuluu?")]
		expect(parseRecords(formatRecords([b, a]))).toEqual([a, b])
	})
})

describe("the committed Finnish data", () => {
	const manifest = audioManifestSchema.parse(manifestJson)

	it("names every clip after its own text", () => {
		for (const [text, file] of Object.entries(manifest.clips))
			expect(file, text).toBe(clipFile(manifest.voice, text))
	})

	it("overrides only with a respelling or a reason", () => {
		for (const [text, override] of Object.entries(
			overridesSchema.parse(overrides),
		))
			expect(override.spoken ?? override.accepted, text).toBeTruthy()
	})
})
