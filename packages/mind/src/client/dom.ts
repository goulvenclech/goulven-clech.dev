type Child = Node | string | null | false
type Attribute = string | true | null | undefined | false

/** Text always goes in as text nodes, so no answer or card can add markup. */
export function el<K extends keyof HTMLElementTagNameMap>(
	tag: K,
	attributes: Record<string, Attribute> = {},
	...children: Child[]
): HTMLElementTagNameMap[K] {
	const element = document.createElement(tag)
	for (const [name, value] of Object.entries(attributes))
		if (value !== null && value !== undefined && value !== false)
			element.setAttribute(name, value === true ? "" : value)
	element.append(
		...children.filter((child) => child !== null && child !== false),
	)
	return element
}

/** For the drawings written in this folder only: the markup is not escaped. */
export function drawing(markup: string): SVGElement {
	const template = document.createElement("template")
	template.innerHTML = markup
	return template.content.firstElementChild as SVGElement
}

/** Read out, never seen. */
export const spoken = (text: string, lang?: string): HTMLElement =>
	el("span", { class: "sr-only", lang }, text)
