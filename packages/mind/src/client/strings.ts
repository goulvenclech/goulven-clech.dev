import type { AuthResult } from "$src/store"
import type { FlameState } from "$src/engine"

const cards = (count: number) => (count === 1 ? "1 card" : `${count} cards`)

const daysAgo = (days: number) =>
	days === 0 ? "Today" : days === 1 ? "Yesterday" : `${days} days ago`

/** Every word of the interface. Finnish only ever comes from a deck. */
export const strings = {
	app: "Mind",
	fire: {
		full: "The fire is burning",
		weakened: "The fire is low",
		embers: "Only embers are left",
		out: "The fire is out",
	} satisfies Record<FlameState, string>,
	pack: {
		/** What a pack's button says in one go. */
		name: (title: string, count: number, days: number | null) =>
			`${title}, ${cards(count)} left today` +
			(days === null ? "" : `, last lesson ${daysAgo(days).toLowerCase()}`),
		loading: "Loading the cards",
		done: "Done for today",
		nothingDue: "No cards today",
		lastLesson: "Last lesson",
		daysAgo,
		failed: "The cards didn’t load.",
	},
	notice: {
		unsaved:
			"Some answers aren’t saved yet. Keep this page open, and Mind will try again.",
		locked: "Sync is off.",
		abandoned: (count: number) =>
			count === 1
				? "1 answer couldn’t sync. It stays on this device only."
				: `${count} answers couldn’t sync. They stay on this device only.`,
		offline: "You’re offline. Your answers will sync later.",
		pending: "Some answers haven’t synced yet. Mind will try again.",
		storage:
			"Mind can’t open its storage in this browser. Allow storage for this site, then try again.",
	},
	retry: "Try again",
	/** The page served for an address that leads nowhere. */
	lost: {
		message: "This page doesn’t exist.",
		home: "Open Mind",
	},
	password: {
		enter: "Enter password",
		title: "Password",
		ask: "Enter your password (the same as Body)",
		askAgain: "Enter your password again (the same as Body)",
		why: "Your answers will sync across your devices.",
		empty: "Type your password first.",
		refused: {
			unauthorized: "Wrong password. Try again.",
			"rate-limited": "Too many attempts. Wait a minute, then try again.",
			offline:
				"Couldn’t reach the server. Check your connection, then try again.",
		} satisfies Record<Exclude<AuthResult, "ok">, string>,
		submit: "Continue",
		checking: "Checking…",
		syncing: "Syncing…",
		cancel: "Cancel",
	},
	lesson: {
		types: { listen: "Listen", write: "Write", cloze: "Fill the gap" },
		writeSentence: "Write the sentence",
		fresh: "New",
		photo: (credit: string) => `Photo: ${credit}`,
		leave: "Leave the lesson",
		progress: (left: number) => `${cards(left)} left in this lesson`,
		offline: "Offline, answers saved",
		newDay: "New day, new lesson",
		field: "Your answer in Finnish",
		heard: "What you heard in Finnish",
		sentenceField: "The sentence in Finnish",
		/** Read out where the sentence has its blank. */
		gap: "gap",
		check: "Check",
		unknown: "I don’t know",
		next: "Next",
		wasRight: "I was right",
		wrote: "You wrote",
		answer: "Answer",
		right: "Right",
		/** After the Finnish word that was typed: another word of the pack. */
		means: (meaning: string) => ` means ${meaning}.`,
		/** After the Finnish word that was typed: the right word, another form. */
		otherForm: (typed: string, answer: string) =>
			` is ${typed}. The answer is ${answer}.`,
		replay: "Play again",
		silent: "The sound didn’t play.",
		silentHelp: "The sound didn’t play. Try again, or read it instead.",
		read: "Read it instead",
		reveal: "Show the answer",
		grade: "Did you know it?",
		gradeSentence: "Did you understand it?",
		wordRight: (word: string) => `The card’s word, ${word}, is right.`,
		otherWording: "Right too. The pronoun is optional.",
		otherSentence: {
			order: "Another order. Is it right?",
			sentence: "Another sentence. Is it right?",
		},
		gradeWording: "Is your sentence right?",
		missed: "Missed",
		gotIt: "Got it",
		unsaved: "This answer wasn’t saved.",
		unsavedHelp: "Your browser couldn’t store it. Try again before you go on.",
	},
}
