import { lastIndexAtOrBefore } from '../timing/timeWindow'
import type { CodeInterval } from './codes'

/** Drawn where more than one code covers a stretch. Dark enough to stand apart from the
 * pure RGB path colors and the mid-grey axes. */
export const MIXED_CODE_COLOR = '#333333'

/** A stretch of a path drawn in one color. `from` and `to` are inclusive point indexes;
 * neighbouring runs share their boundary point, so together they cover every segment. */
export interface ColorRun {
  color: string
  from: number
  to: number
}

/** The whole path as color runs, in time order: the path's color where uncoded, a code's
 * color where one code covers it, and the mixed color where codes overlap. Shared by the 2D
 * and 3D views. Stretches too short to cover a segment are dropped. `colors` holds each
 * slot's color, as in the code definitions. */
export function colorRuns(
  points: readonly { time: number }[],
  codes: readonly CodeInterval[],
  pathColor: string,
  colors: readonly string[]
): ColorRun[] {
  if (points.length === 0) return []
  const events = codes
    .flatMap(({ slot, start, end }) => [
      { time: start, slot, delta: 1 },
      { time: end, slot, delta: -1 },
    ])
    .sort((a, b) => a.time - b.time)
  const active = new Map<number, number>() // slot -> how many of its intervals cover now
  const runs: ColorRun[] = []
  let color = pathColor
  let from = 0
  let firstPointColor = pathColor
  const close = (to: number) => {
    if (to <= from) return
    const last = runs.at(-1)
    if (last && last.color === color) last.to = to
    else runs.push({ color, from, to })
    from = to
  }
  for (let i = 0; i < events.length; ) {
    const time = events[i].time
    for (; i < events.length && events[i].time === time; i++) {
      const { slot, delta } = events[i]
      const count = (active.get(slot) ?? 0) + delta
      if (count > 0) active.set(slot, count)
      else active.delete(slot)
    }
    const next =
      active.size === 0
        ? pathColor
        : active.size === 1
          ? (colors[active.keys().next().value!] ?? pathColor)
          : MIXED_CODE_COLOR
    if (time <= points[0].time) firstPointColor = next
    if (next === color) continue
    close(Math.max(0, lastIndexAtOrBefore(points, time)))
    color = next
  }
  close(points.length - 1)
  return runs.length > 0 ? runs : [{ color: firstPointColor, from: 0, to: 0 }]
}
