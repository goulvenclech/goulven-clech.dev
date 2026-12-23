import { formatDate } from "$src/dateUtils"
import { ratingText } from "$src/catalogue/reviewUtils"
import type { Emotion, Review } from "$src/catalogue/apiTypes"

// Links come from outside services: `javascript:` must not run.
const WEB_ADDRESS = /^https?:\/\//i

/**
 * A web component to display a review card
 */
export class ReviewCard extends HTMLElement {
	private review: Review | null = null
	private emotionsMap: Map<number, Emotion> = new Map()

	constructor() {
		super()
	}

	/**
	 * Set the review data and emotions map for the card
	 */
	setReviewData(review: Review, emotionsMap: Map<number, Emotion>) {
		this.review = review
		this.emotionsMap = emotionsMap
		this.render()
		return this
	}

	/**
	 * Render the review card
	 */
	private render() {
		if (!this.review) return

		const { review } = this
		const title = review.source_name || review.source_id

		const link = document.createElement("a")
		link.className = "card"
		link.href = WEB_ADDRESS.test(review.source_link) ? review.source_link : "#"
		link.target = "_blank"
		link.rel = "noopener"

		const img = document.createElement("img")
		img.loading = "lazy"
		img.decoding = "async"
		img.alt = `Cover for ${title}`
		img.src =
			review.source_img || `https://picsum.photos/seed/${review.source_id}/800`

		const cover = document.createElement("div")
		cover.className = "card-image"
		cover.append(img)

		const heading = document.createElement("h3")
		heading.textContent = title

		const feeling = document.createElement("p")
		feeling.append(
			`${ratingText(review.rating, review.source)}, felt `,
			...this.emotionNodes(review.emotions),
			".",
		)

		const date = document.createElement("span")
		date.className = "whitespace-nowrap"
		date.textContent = `–\u00a0${formatDate(new Date(review.inserted_at))}`

		const comment = document.createElement("p")
		comment.append(`« ${review.comment} » `, date)

		const article = document.createElement("article")
		article.append(heading, feeling, comment)

		link.append(cover, article)
		this.replaceChildren(link)
	}

	private emotionNodes(ids: number[]): (string | HTMLElement)[] {
		const names = ids
			.map((id) => this.emotionsMap.get(id)?.name)
			.filter((name) => name !== undefined)
		if (names.length === 0) return ["various emotions"]

		return names.flatMap((name, index) => {
			const emotion = document.createElement("i")
			emotion.textContent = name
			return index === 0 ? [emotion] : [", ", emotion]
		})
	}
}

// Register the component
customElements.define("review-card", ReviewCard)
