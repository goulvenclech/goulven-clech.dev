import type { Deck } from "$src/deck/exercise"
import {
	flameOf,
	localDay,
	replayLog,
	startSession,
	type FlameState,
	type Progress,
} from "$src/engine"
import {
	appendEntries,
	readLog,
	requestSyncToken,
	sync,
	syncToken,
	takeAbandoned,
} from "$src/store"
import { createPlayer, type Player, type Sound } from "./audio"
import { PAUSED } from "./brazier"
import { el } from "./dom"
import { homeModel, homeNotice, isLitOn, type DeckSlot } from "./home"
import { createHome, noticeText, storageView, type Home } from "./homeView"
import { createJournal } from "./journal"
import { keyAction, type KeyPress } from "./keyboard"
import { clipOf, createLesson, startsWithSound, type Lesson } from "./lesson"
import type { CardSet, LessonNotice, LessonScreen } from "./card"
import { lessonView, saying } from "./lessonView"
import { packs as allPacks, type Pack } from "./packs"
import { passwordDialog } from "./passwordDialog"
import { FOCUS_ATTRIBUTE, KEEPER_FOCUS, showSound } from "./sheet"

const TABBING = "tabbing"

interface OpenLesson {
	lesson: Lesson
	deck: Deck
	cards: CardSet
	day: string
	notice: LessonNotice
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

	/** Home while it is on screen. */
	let home: Home | null = null
	/** The fire before the day's first answer, until home has shown it. */
	let relitFrom: FlameState | undefined

	function renderHome() {
		if (!progress) {
			home = null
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
		if (!home) {
			home = createHome({
				onOpen: openPack,
				onReload: (id) => void loadPack(id),
				onPassword: () => askPassword(() => void refresh()),
			})
			show(home.element)
		}
		// Not lit after all if that answer could not be stored.
		home.update({
			model,
			notice,
			relitFrom: isLitOn(today(), progress) ? relitFrom : undefined,
		})
		relitFrom = undefined
		sayOnce(notice ? noticeText(notice) : "")
	}

	/** « show » has emptied the region: a notice there from the start counts too. */
	function sayOnce(text: string) {
		if (live.textContent === text) return
		live.replaceChildren(...(text ? [el("p", {}, text)] : []))
	}

	/** Reads what other tabs, devices and lessons added. */
	async function refresh() {
		await saveAnswers()
		// A read that fails later on must not take back what is on screen.
		progress = await readLog().then(replayLog, () => progress)
		if (!open && !root.querySelector("dialog")) renderHome()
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
		const { pending } = await sync()
		// Not the store's own `offline`: it also means a server that is down.
		lastSync = { offline: !navigator.onLine, pending }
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
		// Left open overnight, the last lesson may have lit yesterday's.
		relitFrom = undefined
		const pack = packs.find((candidate) => candidate.id === id)
		const deck = slots.get(id)
		if (!pack || !progress || !deck || typeof deck === "string")
			return renderHome()
		const cards = pack.cards(deck)
		if (cards instanceof Promise) return void openWhenReady(id, deck, cards)
		const day = today()
		const session = startSession({ deck, progress, today: day })
		if (session.phase.kind === "done")
			return open ? leaveLesson() : renderHome()
		if (!open) history.pushState({ lesson: true }, "")
		const lesson = createLesson({
			session,
			judge: cards.judge,
			record(entry) {
				// Read now: another device may have lit it since the lesson opened.
				if (progress && !isLitOn(entry.day, progress))
					relitFrom ??= flameOf(progress, entry.day).state
				journal.record(entry)
			},
			onChange: () => onLessonChange(lesson),
		})
		open = { lesson, deck, cards, day, notice }
		home = null
		shownCard = null
		cards.preload(session, player)
		onLessonChange(lesson)
	}

	/** Home stays, and its pack shows the wait. */
	async function openWhenReady(
		id: string,
		deck: Deck,
		cards: Promise<CardSet>,
	) {
		slots.set(id, "loading")
		renderHome()
		const isReady = await cards.then(
			() => true,
			() => false,
		)
		slots.set(id, isReady ? deck : "failed")
		// Another pack may have opened meanwhile.
		if (open || root.querySelector("dialog")) return
		if (isReady) startLesson(id)
		else renderHome()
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
		const { element, announce } = lessonView(screenOf(open), open.cards)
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
		const { deck } = open
		open = null
		leaving = false
		player.stop()
		await refresh()
		home?.focusPack(deck.id)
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
		document.documentElement.classList.toggle(
			PAUSED,
			document.visibilityState === "hidden",
		)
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
				({ dataset }) => dataset.key!.split(",").includes(action.key),
			)
			// In a lesson Space only replays. With no sound to play, the browser
			// would press the focused button, and skip what is being read.
			const isIdleReplay = open && action.key === " "
			if (!target && !isIdleReplay) return
			target?.click()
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
	const focused = target?.getAttribute(FOCUS_ATTRIBUTE)
	return {
		key: digitOf(event) ?? event.key,
		repeat: event.repeat,
		modified: event.metaKey || event.ctrlKey || event.altKey,
		focus:
			target?.matches("input, textarea") && focused !== KEEPER_FOCUS
				? "field"
				: !target?.matches("button")
					? "none"
					: focused === "main"
						? "main"
						: "control",
		tabbed,
	}
}

/** The key itself: a French keyboard types « & » and « é » where 1 and 2 are. */
const digitOf = ({ code, shiftKey }: KeyboardEvent): string | undefined =>
	shiftKey ? undefined : /^Digit(\d)$/.exec(code)?.[1]
