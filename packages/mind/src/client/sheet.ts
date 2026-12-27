import type { Sound } from "./audio"
import { el } from "./dom"
import { icons } from "./icons"
import { strings } from "./strings"
import { splitAsides } from "./typesetting"

/** Lets the page find what to focus once it is on screen. */
export const FOCUS_ATTRIBUTE = "data-focus"
/** The hidden field that holds a phone's keyboard open between two cards. */
export const KEEPER_FOCUS = "keeper"

export interface ButtonOptions {
	label: string
	onPress?: () => void
	/** Keys that press it, as `KeyboardEvent.key` in lower case: "2,enter". */
	key?: string
	/** The key as shown beside the label, where there is a keyboard. */
	hint?: string
	icon?: SVGElement
	/** Submits the form it is in, instead of `onPress`. */
	submit?: boolean
	focus?: boolean
}

/** `main` goes on; `quiet` is a real alternative. */
export function button(
	kind: "main" | "quiet",
	{ label, onPress, key, hint, icon, submit, focus }: ButtonOptions,
): HTMLButtonElement {
	const element = el(
		"button",
		{
			type: submit ? "submit" : "button",
			class: `btn is-${kind}`,
			"data-key": key,
			[FOCUS_ATTRIBUTE]: focus && "main",
		},
		icon ?? null,
		el("span", {}, label),
		hint ? el("kbd", { "aria-hidden": "true" }, hint) : null,
	)
	if (onPress) element.addEventListener("click", onPress)
	return element
}

export function closeButton(
	label: string,
	onPress: () => void,
): HTMLButtonElement {
	const element = el(
		"button",
		{ type: "button", class: "close", "aria-label": label },
		icons.cross(),
	)
	element.addEventListener("click", onPress)
	return element
}

const soundLabel = (sound: Sound) =>
	sound === "failed"
		? `${strings.lesson.silent} ${strings.retry}`
		: strings.lesson.replay

/** A Finnish sentence that shows its word in use. */
export const exampleLine = ({ fi, en }: { fi: string; en: string }) =>
	el(
		"p",
		{ class: "example" },
		el("span", { lang: "fi" }, fi),
		el("span", { class: "translation" }, en),
	)

/** The play button; `showSound` keeps it in step without a new render. */
export function soundButton(
	size: "ear" | "hear",
	sound: Sound,
	onPress: () => void,
): HTMLButtonElement {
	const element = el(
		"button",
		{
			type: "button",
			class: size,
			"data-key": " ",
			"data-sound": sound,
			"aria-label": soundLabel(sound),
		},
		el("span", { class: "when-idle" }, icons.play()),
		el("span", { class: "when-playing" }, icons.bars()),
		el("span", { class: "when-failed" }, icons.again()),
	)
	element.addEventListener("click", onPress)
	return element
}

export function showSound(root: ParentNode, sound: Sound): void {
	for (const element of root.querySelectorAll("[data-sound]")) {
		element.setAttribute("data-sound", sound)
		element.setAttribute("aria-label", soundLabel(sound))
	}
}

/** Bracketed notes stay quiet beside the text they qualify. */
export const withAsides = (text: string): Node[] =>
	splitAsides(text).map((part) =>
		part.aside
			? el("span", { class: "aside" }, part.text)
			: document.createTextNode(part.text),
	)
