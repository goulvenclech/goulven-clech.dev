/**
 * Everything computed from the review log, as pure functions. Nothing returned
 * here is worth storing: read the log, replay it, ask.
 *
 * ```ts
 * const today = localDay(new Date())
 * const progress = replayLog(await readLog())
 * const home = homeSummary({ decks, progress, today })
 *
 * let session = startSession({ deck, progress, today })
 * // Render `session.phase`, then on each action:
 * const answered = submitAnswer(session, {
 *   typed,
 *   ms,
 *   stamp: createStamp(),
 *   judge: cards.judge,
 * })
 * await appendEntries([answered.entry])
 * session = answered.session
 * ```
 */
export { localDay } from "$src/dates"
export type { Comparison, DiffPart } from "./answer"
export { flameOf, type Flame, type FlameState } from "./flame"
export { replayLog, type Progress } from "./progress"
export {
	continueSession,
	createStamp,
	gradeAnswer,
	overruleAnswer,
	startSession,
	submitAnswer,
	type Feedback,
	type Phase,
	type Session,
	type Stamp,
} from "./session"
export { homeSummary, type HomeSummary, type LessonSummary } from "./summary"
