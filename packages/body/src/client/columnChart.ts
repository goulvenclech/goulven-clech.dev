import { columns } from "../columns"
import { SPARKLINE_HEIGHT, SPARKLINE_WIDTH } from "../sparkline"
import { dottedPath } from "./trendChart"

const SVG_NS = "http://www.w3.org/2000/svg"

export function columnChart(
	values: readonly (number | null)[],
	label: string,
	titleOf: (index: number) => string,
): SVGSVGElement {
	const { bars, untracked } = columns(values)

	const svg = document.createElementNS(SVG_NS, "svg")
	svg.setAttribute("viewBox", `0 0 ${SPARKLINE_WIDTH} ${SPARKLINE_HEIGHT}`)
	svg.setAttribute("class", "w-full")
	svg.setAttribute("role", "img")
	svg.setAttribute("aria-label", label)

	if (untracked) svg.append(dottedPath(untracked))

	for (const bar of bars) {
		const rect = document.createElementNS(SVG_NS, "rect")
		rect.setAttribute("x", bar.x.toFixed(1))
		rect.setAttribute("y", bar.y.toFixed(1))
		rect.setAttribute("width", bar.width.toFixed(1))
		rect.setAttribute("height", bar.height.toFixed(1))
		rect.setAttribute("rx", String(Math.min(2, bar.height / 2)))
		if (bar.index === values.length - 1)
			rect.setAttribute("class", "fill-primary")
		else rect.setAttribute("fill", "currentColor")
		const title = document.createElementNS(SVG_NS, "title")
		title.textContent = titleOf(bar.index)
		rect.append(title)
		svg.append(rect)
	}
	return svg
}
