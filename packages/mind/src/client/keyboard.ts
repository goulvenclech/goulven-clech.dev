export interface KeyPress {
	key: string
	repeat: boolean
	/** Any of Ctrl, Alt or Cmd: the browser's own shortcuts. */
	modified: boolean
	/** What has focus. `main` is the button focused by the page itself. */
	focus: "field" | "main" | "control" | "none"
	/** Whether the learner moved the focus with Tab since the card changed. */
	tabbed: boolean
}

export type KeyAction =
	| { kind: "native" }
	/** Held down: without this, Enter would answer card after card. */
	| { kind: "swallow" }
	| { kind: "leave" }
	/** Press the button that carries this key in its `data-key`. */
	| { kind: "press"; key: string }

/** One place for every key, so that typing never triggers a shortcut. */
export function keyAction({
	key,
	repeat,
	modified,
	focus,
	tabbed,
}: KeyPress): KeyAction {
	const onButton = focus === "main" || focus === "control"
	if (repeat) {
		const runsOn = key === "Enter" || (key === " " && onButton)
		return { kind: runsOn ? "swallow" : "native" }
	}
	if (modified) return { kind: "native" }
	if (key === "Escape") return { kind: "leave" }
	if (focus === "field" || key === "Tab") return { kind: "native" }
	// A clicked button keeps the focus, but Enter still means the main one.
	if (key === "Enter" && (focus === "main" || (onButton && tabbed)))
		return { kind: "native" }
	// Space replays the sound, unless the learner tabbed to a button.
	if (key === " " && onButton && (tabbed || focus === "control"))
		return { kind: "native" }
	return { kind: "press", key: key.toLowerCase() }
}
