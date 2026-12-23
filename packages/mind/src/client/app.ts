import type { Deck } from "$src/deck/exercise"
import { localDay, replayLog, startSession, type Progress } from "$src/engine"
import {
	appendEntries,
	pendingCount,
	readLog,
	requestSyncToken,
	sync,
	syncToken,
	takeAbandoned,
} from "$src/store"
import { createPlayer, type Player, type Sound } from "./audio"
import { el } from "./dom"
import { homeModel, homeNotice, type DeckSlot } from "./home"
import { homeView, storageView } from "./homeView"
import { createJournal } from "./journal"
import { keyAction, type KeyPress } from "./keyboard"
import {
	clipOf,
	clipsOf,
	createLesson,
	startsWithSound,
	type Lesson,
} from "./lesson"
import {
	lessonView,
	saying,
	type LessonNotice,
	type LessonScreen,
} from "./lessonView"
import { packs as allPacks, type Pack } from "./packs"
import { passwordDialog } from "./passwordDialog"
import { FOCUS_ATTRIBUTE, showSound } from "./sheet"

const TABBING = "tabbing"

interface OpenLesson {
	lesson: Lesson
	deck: Deck
	day: string
	notice: LessonNotice
	/** Whether the fire was lit before it, by an earlier lesson today. */
	litBefore: boolean
}

/** Home and lesson are one page: a page load would lose the right to play sound. */
export async function startApp(
	root: HTMLElement,
	/** Never replaced, so that screen readers follow it. */
	live: HTMLElement,
	{
		packs = allPacks,
		player: givenPlayer,
	}: {
		packs?: readonly Pack[]
		player?: (on: (sound: Sound) => void) => Player
	} = {},
): Promise<void> {
	const slots = new Map<string, DeckSlot>()
	let progress: Progress | null = null
	let open: OpenLesson | null = null
	let lastSync: { offline: boolean; pending: number } | null = null
	let abandoned = 0
	let unsaved = false
	let tabbed = false
	let leaving = false

	const onSound = (sound: Sound) => {
		if (!open) return
		// A failure changes what the card offers; the rest is only its button.
		if (sound === "failed" || root.querySelector('[data-sound="failed"]'))
			renderLesson()
		else showSound(root, sound)
	}
	const player = (givenPlayer ?? ((onChange) => createPlayer({ onChange })))(
		onSound,
	)
	const journal = createJournal(appendEntries, () => {
		unsaved = true
		if (open) renderLesson()
	})

	/** Stores what a failed write left behind, and lifts its screen. */
	async function saveAnswers(): Promise<boolean> {
		if (!(await journal.flush())) return false
		if (unsaved) {
			unsaved = false
			open?.lesson.resume()
		}
		return true
	}

	const show = (element: HTMLElement, announce: readonly Node[] = []) => {
		tabbed = false
		root.replaceChildren(element)
		live.replaceChildren(...announce)
		root
			.querySelector<HTMLElement>(`[${FOCUS_ATTRIBUTE}]`)
			?.focus({ preventScroll: true })
	}

	// Home

	/** What home shows now: a sync that changes nothing must not redraw it. */
	let shownHome: string | null = null

	function renderHome({ litBefore = true } = {}) {
		if (!progress) {
			shownHome = null
			return show(storageView({ onRetry: () => void refresh() }))
		}
		// Taking the count clears it: not while nobody is looking.
		if (document.visibilityState === "visible") abandoned += takeAbandoned()
		const model = homeModel({ packs, slots, progress, today: today() })
		const notice = homeNotice({
			hasToken: syncToken() !== null,
			hasAnswers: progress.reviews.length > 0,
			unsaved,
			abandoned,
			sync: lastSync,
		})
		const next = JSON.stringify([model, notice])
		if (next === shownHome) return
		shownHome = next
		show(
			homeView({
				model,
				relit: !litBefore && model.litToday,
				notice,
				onOpen: openPack,
				onReload: (id) => void loadPack(id),
				onPassword: () => askPassword(() => void refresh()),
			}),
		)
	}

	/** Reads what other tabs, devices and lessons added. */
	async function refresh(options?: { litBefore: boolean }) {
		await saveAnswers()
		// A read that fails later on must not take back what is on screen.
		progress = await readLog().then(replayLog, () => progress)
		if (!open && !root.querySelector("dialog")) renderHome(options)
	}

	async function loadPack(id: string) {
		const pack = packs.find((candidate) => candidate.id === id)
		if (!pack) return
		const update = (slot: DeckSlot) => {
			slots.set(id, slot)
			if (!open && !root.querySelector("dialog")) renderHome()
		}
		update("loading")
		update(await pack.load().catch(() => "failed" as const))
	}

	async function exchange() {
		await saveAnswers()
		// It only rejects on a site built without its API address.
		const { offline, pending } = await sync().catch(async () => ({
			offline: true,
			pending: await pendingCount().catch(() => 0),
		}))
		lastSync = { offline, pending }
		await refresh()
	}

	// Lesson

	function openPack(id: string) {
		player.unlock()
		if (syncToken()) startLesson(id)
		else askPassword(() => startLesson(id))
	}

	function askPassword(onDone: () => void) {
		const dialog = passwordDialog({
			again: (progress?.reviews.length ?? 0) > 0,
			onSubmit: player.unlock,
			authenticate: requestSyncToken,
			sync: exchange,
			onDone,
			onCancel: () => void refresh(),
		})
		root.append(dialog)
		dialog.showModal()
	}

	/** Starts in the tap itself, or a phone would not open its keyboard. */
	function startLesson(id: string, notice: LessonNotice = offlineNotice()) {
		const deck = slots.get(id)
		if (!progress || !deck || typeof deck === "string") return renderHome()
		const day = today()
		const session = startSession({ deck, progress, today: day })
		if (session.phase.kind === "done")
			return open ? leaveLesson() : renderHome()
		if (!open) history.pushState({ lesson: true }, "")
		const litBefore = homeModel({ packs, slots, progress, today: day }).litToday
		const lesson = createLesson({
			session,
			record: journal.record,
			onChange: () => onLessonChange(lesson),
		})
		open = { lesson, deck, day, notice, litBefore }
		shownHome = null
		shownCard = null
		player.preload(clipsOf(session))
		onLessonChange(lesson)
	}

	let shownCard: unknown = null
	function onLessonChange(lesson: Lesson) {
		if (!open || open.lesson !== lesson) return
		const { session } = lesson
		if (session.phase.kind === "done") return void finishLesson()
		const card = session.phase
		const isNewCard = card !== shownCard && card.kind !== "feedback"
		// Said once, on the first card of the new lesson.
		if (isNewCard && shownCard && open.notice === "newDay") open.notice = null
		shownCard = card
		if (isNewCard) player.stop()
		renderLesson()
		const clip = clipOf(session)
		if (isNewCard && clip && startsWithSound(session)) void player.play(clip)
	}

	function renderLesson() {
		if (!open) return
		const { element, announce } = lessonView(screenOf(open))
		show(element, announce)
	}

	function screenOf({ lesson, notice }: OpenLesson): LessonScreen {
		return {
			lesson,
			sound: player.sound,
			notice,
			unsaved,
			touch: matchMedia("(pointer: coarse)").matches,
			onLeave: leaveLesson,
			onReplay: () => {
				const clip = clipOf(lesson.session)
				if (clip) void player.play(clip)
			},
			onRetrySave: () => void saveAnswers(),
		}
	}

	async function finishLesson() {
		// A failed write shows its own screen, and ends the lesson once retried.
		if (await saveAnswers()) leaveLesson()
	}

	function leaveLesson() {
		// `back` takes a moment: a second one would leave the site.
		if (!open || leaving) return
		if (!history.state?.lesson) return void closeLesson()
		leaving = true
		history.back()
	}

	async function closeLesson() {
		if (!open) return
		const { litBefore } = open
		open = null
		leaving = false
		player.stop()
		await refresh({ litBefore })
		void exchange()
	}

	const offlineNotice = (): LessonNotice =>
		navigator.onLine ? null : "offline"

	/** In place: a new render would wipe an answer being typed. */
	function showConnection() {
		if (!open) return
		open.notice = offlineNotice()
		const says = saying(screenOf(open))
		const line = root.querySelector(".says")
		if (!line || line.textContent === says) return
		line.textContent = says
		live.replaceChildren(...(says ? [el("p", {}, says)] : []))
	}

	// The page

	addEventListener("popstate", () => void closeLesson())
	addEventListener("online", () => {
		showConnection()
		void exchange()
	})
	addEventListener("offline", showConnection)
	document.addEventListener("visibilitychange", async () => {
		if (document.visibilityState === "hidden") {
			player.stop()
			return void exchange()
		}
		await refresh()
		// Left open overnight: what was due yesterday is not today's lesson.
		if (open && open.day !== today()) startLesson(open.deck.id, "newDay")
		// The one sent on the way out may have been cut short.
		void exchange()
	})
	addEventListener("keydown", (event) => {
		if (event.key === "Tab") {
			tabbed = true
			document.documentElement.classList.add(TABBING)
		}
		if (root.querySelector("dialog")) return
		const action = keyAction(keyPress(event, tabbed))
		if (action.kind === "native") return
		if (action.kind === "press") {
			const target = [...root.querySelectorAll<HTMLElement>("[data-key]")].find(
				({ dataset }) => dataset.key === action.key,
			)
			if (!target) return
			target.click()
		}
		if (action.kind === "leave") leaveLesson()
		event.preventDefault()
	})

	// Reloaded during a lesson: the page is home again, and so is its history.
	if (history.state?.lesson) history.replaceState(null, "")
	for (const { id } of packs) slots.set(id, "loading")
	await refresh()
	await Promise.all(packs.map(({ id }) => loadPack(id)))
	await exchange()
}

const today = () => localDay(new Date())

function keyPress(event: KeyboardEvent, tabbed: boolean): KeyPress {
	const target = event.target instanceof Element ? event.target : null
	return {
		key: digitOf(event) ?? event.key,
		repeat: event.repeat,
		modified: event.metaKey || event.ctrlKey || event.altKey,
		focus: target?.matches("input, textarea")
			? "field"
			: !target?.matches("button")
				? "none"
				: target.getAttribute(FOCUS_ATTRIBUTE) === "main"
					? "main"
					: "control",
		tabbed,
	}
}

/** The key itself: a French keyboard types « & » and « é » where 1 and 2 are. */
const digitOf = ({ code, shiftKey }: KeyboardEvent): string | undefined =>
	shiftKey ? undefined : /^Digit(\d)$/.exec(code)?.[1]
