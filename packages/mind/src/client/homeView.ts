import { brazier } from "./brazier"
import { el, spoken } from "./dom"
import type { HomeModel, HomeNotice, PackModel } from "./home"
import { icons } from "./icons"
import { button, FOCUS_ATTRIBUTE } from "./sheet"
import { strings } from "./strings"

export interface HomeActions {
	onOpen: (pack: string) => void
	onReload: (pack: string) => void
	onPassword: () => void
}

export interface HomeShown {
	model: HomeModel
	notice: HomeNotice
	/** The fire just came back, with the first lesson of the day. */
	relit?: boolean
}

export interface Home {
	element: HTMLElement
	update: (shown: HomeShown) => void
	/** Puts keyboards and screen readers back on the pack they come from. */
	focusPack: (id: string) => void
}

/**
 * Stays on screen while its parts change: a sync that ends must not cut the
 * fire's animation, nor take the focus from a pack.
 */
export function createHome(actions: HomeActions): Home {
	const fire = el("div", { class: "fire" })
	const packs = el("ul", { class: "packs", role: "list" })
	const status = el("div", { class: "status" })

	const focusPack = (id: string) => {
		const target = [...packs.querySelectorAll<HTMLElement>("[data-pack]")].find(
			({ dataset }) => dataset.pack === id,
		)
		target?.setAttribute(FOCUS_ATTRIBUTE, "main")
		target?.focus({ preventScroll: true })
	}

	const showFire = whenChanged((state: HomeModel["fire"], relit: boolean) =>
		fire.replaceChildren(brazier(state, { catching: relit })),
	)
	const showPacks = whenChanged((models: PackModel[]) => {
		const focused = document.activeElement?.closest("li")
		const index = focused ? [...packs.children].indexOf(focused) : -1
		packs.replaceChildren(
			...models.map((model) => el("li", {}, ...packView(model, actions))),
		)
		if (models[index]) focusPack(models[index].id)
	})
	const showStatus = whenChanged((notice: HomeNotice, [first]: PackModel[]) => {
		const hadFocus = status.contains(document.activeElement)
		status.replaceChildren(...noticeView(notice, actions))
		if (hadFocus && first) focusPack(first.id)
	})

	return {
		element: el("div", { class: "home" }, fire, packs, status),
		update({ model, notice, relit = false }) {
			showFire(model.fire, relit)
			showPacks(model.packs)
			showStatus(notice, model.packs)
		},
		focusPack,
	}
}

/** Compares the first argument only: the others say how to show it. */
function whenChanged<T, Rest extends unknown[]>(
	render: (value: T, ...rest: Rest) => void,
) {
	let shown: string | undefined
	return (value: T, ...rest: Rest) => {
		const next = JSON.stringify(value)
		if (next === shown) return
		shown = next
		render(value, ...rest)
	}
}

const CARDS_PER_EDGE = 3

/** The pack is as thick as what is left of it. */
function edges(cardsLeft: number): HTMLElement {
	const count = Math.ceil(cardsLeft / CARDS_PER_EDGE)
	const shadows = Array.from(
		{ length: count },
		(_, i) =>
			`0 ${i * 3 + 2}px 0 var(--edge), 0 ${i * 3 + 3}px 0 var(--edge-line)`,
	)
	return el("div", { class: "edges", style: `box-shadow: ${shadows.join()}` })
}

function packView(
	pack: PackModel,
	{ onOpen, onReload }: HomeActions,
): HTMLElement[] {
	const { id, state, cardsLeft, daysSinceLesson } = pack
	const text = strings.pack
	const title = el("strong", {}, pack.title)
	if (state === "ready") {
		const element = el(
			"button",
			{
				type: "button",
				class: "pack",
				"data-pack": id,
				// The page presses the first one that has it.
				"data-key": "enter",
				"aria-label": text.name(pack.title, cardsLeft, daysSinceLesson),
			},
			title,
			daysSinceLesson !== null &&
				el("small", {}, text.daysAgo(daysSinceLesson)),
			el("b", {}, String(cardsLeft)),
		)
		element.addEventListener("click", () => onOpen(id))
		return [edges(cardsLeft), element]
	}

	const card = (...children: Parameters<typeof el>[2][]) =>
		el(
			"div",
			{ class: `pack is-${state}`, "data-pack": id, tabindex: "-1" },
			title,
			...children,
		)
	if (state === "loading") return [card(spoken(text.loading))]
	if (state === "failed")
		return [
			card(
				el("small", { role: "alert" }, text.failed),
				button("quiet", {
					label: strings.retry,
					key: "enter",
					onPress: () => onReload(id),
				}),
			),
		]
	return [
		card(
			daysSinceLesson !== null &&
				el(
					"small",
					{},
					spoken(`${text.lastLesson} `),
					text.daysAgo(daysSinceLesson),
				),
			spoken(state === "done" ? text.done : text.nothingDue),
			state === "done" && icons.tick(),
		),
	]
}

export const noticeText = (notice: NonNullable<HomeNotice>): string =>
	notice.kind === "abandoned"
		? strings.notice.abandoned(notice.count)
		: strings.notice[notice.kind]

function noticeView(
	notice: HomeNotice,
	{ onPassword }: HomeActions,
): HTMLElement[] {
	if (!notice) return []
	const line = el("p", {}, noticeText(notice))
	return notice.kind === "locked"
		? [
				line,
				button("quiet", {
					label: strings.password.enter,
					onPress: onPassword,
				}),
			]
		: [line]
}

export function storageView({ onRetry }: { onRetry: () => void }): HTMLElement {
	return el(
		"div",
		{ class: "blocked" },
		el("p", { role: "alert" }, strings.notice.storage),
		button("quiet", { label: strings.retry, key: "enter", onPress: onRetry }),
	)
}
