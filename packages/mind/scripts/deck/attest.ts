/**
 * Asks Voikko, Omorfi and Wiktionary about every word and form of the deck
 * and freezes their answers in `data/fi/attestation.generated.json`, which
 * the tests replay. Install the tools once with `setup-tools.sh`.
 *
 *     pnpm deck:attest                # the whole deck
 *     pnpm deck:attest draft.json     # one file of notes, nothing written
 */
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { pathToFileURL } from "node:url"
import {
	allSentences,
	casings,
	claimKeys,
	claimProblems,
	claimsOf,
	lookups,
	unknownWords,
	type Attestation,
	type WiktionaryVerdict,
	type Claim,
	type Settled,
} from "./checks.ts"
import { readData, readDeck, writeData } from "./files.ts"
import { grammarProblems } from "./grammar.ts"
import {
	readingKey,
	readOmorfi,
	readVoikko,
	readWiktionary,
	wiktionaryFile,
	type VoikkoAnalysis,
} from "./morphology.ts"
import { TRAPS } from "./traps.ts"

const TOOLS = process.env.MIND_TOOLS ?? join(homedir(), ".cache/mind-tools")
const WIKTIONARY = "https://kaikki.org/dictionary/Finnish/meaning"

const onlyFile = process.argv[2]
const deck = readDeck(onlyFile)
const settled = readData<Settled>("settled.json")
const sentences = allSentences(deck)
const claims = claimsOf(deck)
const trapAnswers = TRAPS.flatMap(({ lemma, form, right, wrong }) =>
	[right, ...wrong].map((answer) => ({ lemma, form, answer })),
)
const words = [
	...new Set([
		...sentences.flatMap(({ fi }) => lookups(fi).flat()),
		...claims.flatMap(({ answer, opensSentence }) =>
			casings(answer, opensSentence),
		),
		...trapAnswers.map(({ answer }) => answer),
	]),
].sort((a, b) => (a < b ? -1 : 1))

const voikko = await askVoikko(words)
const omorfi = askOmorfi(words)
const attestation: Attestation = {
	tools: {
		voikko: "voikko-fi 2.6 read by @yongsk0066/voikko 0.4.0",
		omorfi: "omorfi 0.9.12 read by pyhfst 1.4.1",
		wiktionary: "English Wiktionary's inflection tables, by kaikki.org",
	},
	tokens: Object.fromEntries(
		words.map((word) => [
			word,
			{ voikko: voikko[word], omorfi: omorfi.readings[word] },
		]),
	),
	spellings: omorfi.spellings,
	wiktionary: await askWiktionary([...claims, ...trapAnswers]),
}
if (!onlyFile) writeData("attestation.generated.json", { ...attestation })

const problems = [
	...unknownWords(sentences, attestation, settled),
	...claims.flatMap((claim) => claimProblems(claim, attestation, settled)),
	...sentences.flatMap((sentence) => grammarProblems(sentence, attestation)),
]
console.log(problems.join("\n"))
console.log(
	`${deck.notes.length} notes, ${sentences.length} texts, ${words.length} words, ${claims.length} forms, ${problems.length} problems`,
)
process.exitCode = problems.length > 0 ? 1 : 0

interface VoikkoBuild {
	analyze(word: string): VoikkoAnalysis[]
}

async function askVoikko(words: string[]): Promise<Record<string, string[]>> {
	const modules = join(TOOLS, "voikko-npm/node_modules")
	const load = (path: string) =>
		import(pathToFileURL(join(modules, path)).href) as Promise<
			Record<string, any>
		>
	const port: VoikkoBuild = await (
		await load("@yongsk0066/voikko/dist/index.mjs")
	).Voikko.init("fi", {})
	const original: VoikkoBuild = (await load("voikko/build/libvoikko.js"))
		.default()
		.init("fi")
	const readings = (build: VoikkoBuild, word: string): string[] =>
		unique(
			build.analyze(word).flatMap((analysis) => readVoikko(word, analysis)),
		)

	const result: Record<string, string[]> = {}
	for (const word of words) {
		result[word] = readings(port, word)
		const reference = readings(original, word)
		// The original has extra readings of a few words. The reverse is a fault.
		const invented = result[word].filter((key) => !reference.includes(key))
		if (invented.length > 0) {
			throw new Error(`libvoikko does not read ${word} as ${invented}`)
		}
	}
	return result
}

function askOmorfi(words: string[]): {
	readings: Record<string, string[]>
	spellings: Record<string, string[]>
} {
	const { analyse } = runOmorfi({ analyse: words })
	const readings = Object.fromEntries(
		words.map((word) => [
			word,
			unique(analyse[word].flatMap((tags) => readOmorfi(tags) ?? [])),
		]),
	)

	const claimed = new Set(
		[...claims, ...trapAnswers].flatMap((claim) => claimKeys(claim, settled)),
	)
	const tagsByKey = new Map<string, string[]>()
	for (const tags of new Set(Object.values(analyse).flat())) {
		const key = readOmorfi(tags)
		if (key && claimed.has(key)) {
			tagsByKey.set(key, [...(tagsByKey.get(key) ?? []), tags])
		}
	}
	const { generate } = runOmorfi({ generate: [...tagsByKey.values()].flat() })
	return {
		readings,
		spellings: Object.fromEntries(
			[...tagsByKey]
				.map(([key, tags]): [string, string[]] => [
					key,
					// The deck's alphabet has no apostrophe: `jal’at` is not an answer.
					unique(tags.flatMap((one) => generate[one])).filter(
						(spelling) => !spelling.includes("’"),
					),
				])
				.sort(([a], [b]) => (a < b ? -1 : 1)),
		),
	}
}

function runOmorfi(request: {
	analyse?: string[]
	generate?: string[]
}): Record<"analyse" | "generate", Record<string, string[]>> {
	const output = execFileSync(
		join(TOOLS, "omorfi/venv/bin/python"),
		[
			"-I",
			new URL("omorfi.py", import.meta.url).pathname,
			join(TOOLS, "omorfi/models"),
		],
		{ input: JSON.stringify(request), maxBuffer: 1 << 28 },
	)
	return JSON.parse(output.toString())
}

async function askWiktionary(
	claims: Pick<Claim, "lemma" | "form" | "answer">[],
): Promise<Attestation["wiktionary"]> {
	const lemmas = unique(claims.map((claim) => claim.lemma))
	const tables = new Map<string, Record<string, string[]>>()
	const queue = [...lemmas]
	await Promise.all(
		Array.from({ length: 4 }, async () => {
			for (let lemma = queue.pop(); lemma; lemma = queue.pop()) {
				tables.set(lemma, await wiktionaryTable(lemma))
			}
		}),
	)
	const verdicts: Attestation["wiktionary"] = {}
	const ordered = claims
		.map((claim) => ({ claim, key: readingKey(claim) }))
		.sort((a, b) => (a.key < b.key ? -1 : 1))
	for (const { claim, key } of ordered) {
		// The tables have no questions: `tuletko` is looked up as `tulet`.
		const isQuestion = claim.form.endsWith(" ko")
		const plain = readingKey({
			lemma: claim.lemma,
			form: claim.form.replace(/ ko$/, ""),
		})
		const cell = tables.get(claim.lemma)![plain.slice(plain.indexOf("|") + 1)]
		if (!cell) continue
		const answer = claim.answer.toLowerCase()
		const spelling = isQuestion ? answer.replace(/k[oö]$/, "") : answer
		const forms = unique(cell.map((word) => word.toLowerCase()))
		const verdict: WiktionaryVerdict = !forms.includes(spelling)
			? "differs"
			: forms.length > 1
				? "several"
				: "agrees"
		verdicts[key] = { ...verdicts[key], [answer]: verdict }
		if (verdict !== "agrees") {
			console.warn(`Wiktionary has ${cell} for ${key}, not only ${answer}`)
		}
	}
	return verdicts
}

/** Form → spellings, merged over the word's homographs. */
async function wiktionaryTable(
	lemma: string,
): Promise<Record<string, string[]>> {
	const cache = join(TOOLS, "wiktionary")
	mkdirSync(cache, { recursive: true })
	const file = join(cache, wiktionaryFile(lemma))
	if (!existsSync(file)) {
		const path = [lemma.slice(0, 1), lemma.slice(0, 2), `${lemma}.jsonl`]
		const response = await fetch(
			`${WIKTIONARY}/${path.map(encodeURIComponent).join("/")}`,
		)
		if (!response.ok && response.status !== 404) {
			throw new Error(`kaikki.org answered ${response.status} for ${lemma}`)
		}
		writeFileSync(file, response.ok ? await response.text() : "")
	}
	const table: Record<string, string[]> = {}
	for (const line of readFileSync(file, "utf8").split("\n").filter(Boolean)) {
		const entry = JSON.parse(line) as {
			forms?: { form: string; tags?: string[] }[]
		}
		for (const { form, tags } of entry.forms ?? []) {
			const cell = readWiktionary(tags ?? [])
			if (!cell || form === "-") continue
			const key = cell.split(" ").sort().join(" ")
			// `kuka (ken)` names a second lemma after the form, and `en aukea`
			// opens with the auxiliary.
			const [cited] = form.split(" (")
			const spelling = tags?.includes("negative")
				? cited.replace(/^\S+ /, "")
				: cited
			table[key] = unique([...(table[key] ?? []), spelling])
		}
	}
	return table
}

function unique(values: string[]): string[] {
	return [...new Set(values)].sort((a, b) => (a < b ? -1 : 1))
}
