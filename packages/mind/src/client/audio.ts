export type Sound = "idle" | "playing" | "failed"

export interface Player {
	readonly sound: Sound
	/** Call inside a tap: phones only let that element play from then on. */
	unlock(): void
	preload(urls: readonly string[]): void
	play(url: string): Promise<void>
	stop(): void
}

/** Ten milliseconds of nothing. */
const SILENCE =
	"data:audio/wav;base64,UklGRnQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YVAAAACAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgICAgA=="
const LOAD_TIMEOUT_MS = 8_000

/** Kept in memory: a lesson goes on when the connection drops. */
async function fetchClip(url: string): Promise<string> {
	const signal = AbortSignal.timeout(LOAD_TIMEOUT_MS)
	let response = await fetch(url, { signal })
	// The browser keeps a 404 met during a deploy as long as a clip.
	if (!response.ok) response = await fetch(url, { signal, cache: "reload" })
	if (!response.ok) throw new Error(`no clip at ${url} (${response.status})`)
	return URL.createObjectURL(await response.blob())
}

export function createPlayer({
	onChange,
	element = new Audio(),
	load = fetchClip,
}: {
	onChange: (sound: Sound) => void
	element?: HTMLAudioElement
	load?: (url: string) => Promise<string>
}): Player {
	const clips = new Map<string, Promise<string>>()
	let sound: Sound = "idle"
	/** The latest request wins: a slow clip must not talk over the next card. */
	let request = 0

	const set = (next: Sound) => {
		if (next === sound) return
		sound = next
		onChange(sound)
	}
	const clip = (url: string) => {
		const known = clips.get(url)
		if (known) return known
		const loading = load(url)
		clips.set(url, loading)
		// Forgotten when it fails, so that "Try again" does.
		loading.catch(() => clips.delete(url))
		return loading
	}
	element.addEventListener("ended", () => set("idle"))

	return {
		get sound() {
			return sound
		},
		unlock() {
			element.src = SILENCE
			element.play().catch(() => {})
		},
		preload(urls) {
			for (const url of urls) void clip(url).catch(() => {})
		},
		async play(url) {
			const mine = ++request
			element.pause()
			set("idle")
			try {
				const source = await clip(url)
				if (mine !== request) return
				element.src = source
				await element.play()
				if (mine === request) set("playing")
			} catch (error) {
				if (mine !== request) return
				// Refused, not broken: the play button is still there to press.
				const refused =
					error instanceof DOMException && error.name === "NotAllowedError"
				set(refused ? "idle" : "failed")
			}
		},
		stop() {
			request++
			element.pause()
			set("idle")
		},
	}
}
