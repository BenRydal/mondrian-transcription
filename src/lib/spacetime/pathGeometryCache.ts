import type p5 from 'p5'
import type { Point } from '$lib/p5/types/sketch'
import type { PathData } from '$lib/stores/drawingState'
import { chunkRanges, type Vec3 } from './geometry'
import type { ColorRun } from '$lib/codes/colorRuns'

export type WebglP5 = p5 & {
  buildGeometry(callback: () => void): p5.Geometry
  freeGeometry(geometry: p5.Geometry): void
  worldToScreen(x: number, y: number, z: number): p5.Vector
}

const GEOMETRY_CHUNK_SIZE = 256
/** How far a dot rises through time, in seconds: enough for a direction, too short to see. */
const DOT_SECONDS = 0.001

type Chunk = { first: Point; last: Point; geometry: p5.Geometry }

/** Built line geometry for each path, in chunks keyed by their point range. Chunks carry no
 * color (p5 drops per-vertex stroke colors when building), so each color run is chunked on
 * its own and drawn in its color; recoloring needs no rebuild. */
export class PathGeometryCache {
  private chunks = new Map<number, Map<string, Chunk>>()
  private key = ''

  freeAll(p: WebglP5) {
    for (const chunks of this.chunks.values())
      for (const c of chunks.values()) p.freeGeometry(c.geometry)
    this.chunks.clear()
  }

  invalidateUnless(p: WebglP5, key: string) {
    if (key === this.key) return
    this.freeAll(p)
    this.key = key
  }

  retainPaths(p: WebglP5, pathIds: ReadonlySet<number>) {
    for (const [id, chunks] of this.chunks) {
      if (pathIds.has(id)) continue
      for (const c of chunks.values()) p.freeGeometry(c.geometry)
      this.chunks.delete(id)
    }
  }

  /** Draw a path as lines, or as a dot per point. */
  draw(
    p: WebglP5,
    path: PathData,
    runs: readonly ColorRun[],
    toScene: (pt: Point) => Vec3,
    dots = false
  ) {
    const drawRange = dots ? drawDots : drawVertices
    const { points } = path
    const cached = this.chunks.get(path.pathId) ?? new Map<string, Chunk>()
    const kept = new Map<string, Chunk>()
    for (const run of runs) {
      p.stroke(run.color)
      if (run.to === run.from) {
        drawDots(p, points, run.from, run.from + 1, toScene)
        continue
      }
      for (const [s, e] of chunkRanges(run.to - run.from + 1, GEOMETRY_CHUNK_SIZE)) {
        const [start, end] = [run.from + s, run.from + e]
        // Only the path's growing tail is drawn directly; everything else is settled.
        if (end === points.length && end - start <= GEOMETRY_CHUNK_SIZE) {
          drawRange(p, points, start, end, toScene)
          continue
        }
        const key = `${dots ? 'dots' : 'line'}:${start}:${end}`
        let chunk = cached.get(key)
        if (!chunk || chunk.first !== points[start] || chunk.last !== points[end - 1]) {
          if (chunk) {
            p.freeGeometry(chunk.geometry)
            cached.delete(key)
          }
          const geometry = p.buildGeometry(() => {
            p.noFill()
            p.stroke(0)
            drawRange(p, points, start, end, toScene)
          })
          chunk = { first: points[start], last: points[end - 1], geometry }
        }
        kept.set(key, chunk)
        p.model(chunk.geometry)
      }
    }
    for (const [key, chunk] of cached) if (kept.get(key) !== chunk) p.freeGeometry(chunk.geometry)
    this.chunks.set(path.pathId, kept)
  }
}

function drawVertices(
  p: p5,
  points: readonly Point[],
  start: number,
  end: number,
  toScene: (pt: Point) => Vec3
) {
  // Not PATH: p5 tessellates PATH shapes inside buildGeometry, scrambling self-crossing strokes.
  p.beginShape(p.LINES)
  for (let i = start + 1; i < end; i++) {
    p.vertex(...toScene(points[i - 1]))
    p.vertex(...toScene(points[i]))
  }
  p.endShape()
}

/** A dot per point, as a very short line whose round caps make the dot. p5 can't build
 * POINTS into a geometry, so real points would have to be sent again every frame. */
function drawDots(
  p: p5,
  points: readonly Point[],
  start: number,
  end: number,
  toScene: (pt: Point) => Vec3
) {
  p.beginShape(p.LINES)
  for (let i = start; i < end; i++) {
    const [x, y, z] = toScene(points[i])
    p.vertex(x, y, z)
    p.vertex(x, y, z + DOT_SECONDS)
  }
  p.endShape()
}
