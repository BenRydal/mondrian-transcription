interface Timed {
  time: number
}

export function lastIndexAtOrBefore(points: readonly Timed[], t: number): number {
  let lo = 0
  let hi = points.length
  while (lo < hi) {
    const mid = (lo + hi) >>> 1
    if (points[mid].time <= t) lo = mid + 1
    else hi = mid
  }
  return lo - 1
}

// A take's last point can be stamped slightly after the time the video reports once paused.
const END_TOLERANCE = 0.05

/** Where a path was at time `t`, or null if it hadn't started. */
export function pointAtTime<T extends Timed>(points: readonly T[], t: number): T | null {
  const last = points.at(-1)
  if (last && last.time - t <= END_TOLERANCE) return last
  return points[lastIndexAtOrBefore(points, t)] ?? null
}

export function trailRange(
  points: readonly Timed[],
  t: number,
  seconds: number
): { start: number; end: number } | null {
  const end = lastIndexAtOrBefore(points, t)
  if (end < 0 || seconds <= 0) return null
  const start = lastIndexAtOrBefore(points, t - seconds) + 1
  return start <= end ? { start, end } : null
}
