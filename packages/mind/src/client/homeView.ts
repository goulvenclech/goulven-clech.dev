import { el } from "./dom"
import type { HomeModel, HomeNotice } from "./home"
import { button } from "./sheet"
import { strings } from "./strings"

export interface HomeScreen {
	model: HomeModel
	notice: HomeNotice
	/** The fire just came back, with the first lesson of the day. */
	relit: boolean
	onOpen: (pack: string) => void
	onReload: (pack: string) => void
	onPassword: () => void
}

export function homeView({ model, onOpen }: HomeScreen): HTMLElement {
	return el(
		"div",
		{ class: "home" },
		...model.packs.map(({ id, title }) =>
			button("main", { label: title, key: "enter", onPress: () => onOpen(id) }),
		),
	)
}

export function storageView({ onRetry }: { onRetry: () => void }): HTMLElement {
	return el(
		"div",
		{ class: "home" },
		el("p", { role: "alert" }, strings.notice.storage),
		button("quiet", { label: strings.retry, onPress: onRetry }),
	)
}
