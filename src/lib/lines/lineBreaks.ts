import type { CodeInterval } from '../codes/codes'
import { colorRuns, type ColorRun } from '../codes/colorRuns'
import { lastIndexAtOrBefore } from '../timing/timeWindow'

/** How recorded paths are drawn: one unbroken line, a new line each time recording starts,
 * or a dot per point. Display only; every style records the same data. */
export const LINE_STYLES = ['continuous', 'segmented', 'dots'] as const
export type LineStyle = (typeof LINE_STYLES)[number]

/** The style a saved config asks for. Sessions saved before there were three styles only
 * have `isContinuousMode`. */
export function savedLineStyle(config: {
  lineStyle?: unknown
  isContinuousMode?: boolean
}): LineStyle {
  const known = LINE_STYLES.find((style) => style === config.lineStyle)
  return known ?? (config.isContinuousMode === false ? 'dots' : 'continuous')
}

/** Drop breaks after `time`, as rewinding drops the points after it. */
export function clipBreaks(breaks: readonly number[] | undefined, time: number) {
  const clipped = breaks?.filter((t) => t <= time)
  return clipped?.length ? clipped : undefined
}

export function sanitizeBreaks(raw: unknown): number[] | undefined {
  if (!Array.isArray(raw)) return undefined
  const breaks = raw.filter((t): t is number => Number.isFinite(t)).sort((a, b) => a - b)
  return breaks.length > 0 ? breaks : undefined
}

/**
 * Cut color runs wherever a new line starts, leaving out the segment that would join it to
 * the line before. Each break is the time of a line's first point. Runs within a line still
 * share their boundary point; a run that doesn't start where the last one ended starts a
 * new line. A line of one point comes out as a run with `from === to`.
 */
export function splitAtBreaks(
  runs: readonly ColorRun[],
  points: readonly { time: number }[],
  breaks: readonly number[] = []
): readonly ColorRun[] {
  if (breaks.length === 0 || runs.length === 0) return runs
  const starts = [0]
  for (const time of breaks) {
    const index = lastIndexAtOrBefore(points, time)
    if (index > starts.at(-1)!) starts.push(index)
  }

  const split: ColorRun[] = []
  let r = 0
  starts.forEach((start, i) => {
    const end = (starts[i + 1] ?? points.length) - 1
    while (r < runs.length - 1 && runs[r].to <= start) r++
    if (start === end) {
      split.push({ color: runs[r].color, from: start, to: end })
      return
    }
    for (let k = r; k < runs.length && runs[k].from < end; k++) {
      split.push({
        color: runs[k].color,
        from: Math.max(runs[k].from, start),
        to: Math.min(runs[k].to, end),
      })
    }
  })
  return split
}

/** The color runs to draw a path with in this style. Shared by the 2D and 3D views. */
export function pathRuns(
  path: { points: readonly { time: number }[]; color: string; breaks?: readonly number[] },
  codes: readonly CodeInterval[],
  codeColors: readonly string[],
  lineStyle: LineStyle
): readonly ColorRun[] {
  const runs = colorRuns(path.points, codes, path.color, codeColors)
  return lineStyle === 'segmented' ? splitAtBreaks(runs, path.points, path.breaks) : runs
}
