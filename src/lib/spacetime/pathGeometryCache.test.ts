import { describe, expect, it } from 'vitest'
import type { PathData } from '$lib/stores/drawingState'
import { PathGeometryCache, type WebglP5 } from './pathGeometryCache'

const LINES = 0x0001

function fakeP5() {
  const shapes: { kind: number | undefined; vertices: number[][]; built: boolean }[] = []
  const strokes: unknown[] = []
  let building = false
  let freed = 0
  const p = {
    LINES,
    beginShape: (kind?: number) => shapes.push({ kind, vertices: [], built: building }),
    vertex: (...v: number[]) => shapes.at(-1)!.vertices.push(v),
    endShape: () => {},
    buildGeometry: (cb: () => void) => {
      building = true
      cb()
      building = false
      return {}
    },
    model: () => {},
    freeGeometry: () => freed++,
    point: () => {},
    noFill: () => {},
    stroke: (color: unknown) => strokes.push(color),
  }
  return { p: p as unknown as WebglP5, shapes, strokes, freed: () => freed }
}

// A self-crossing loop long enough to fill one cached chunk.
const loopPath = (n: number): PathData => ({
  pathId: 1,
  color: '#f00',
  points: Array.from({ length: n }, (_, i) => ({
    x: Math.cos(i / 5) * 100,
    y: Math.sin(i / 3) * 100,
    time: i * 0.1,
    pathId: 1,
  })),
})

const toScene = (pt: { x: number; y: number; time: number }): [number, number, number] => [
  pt.x,
  pt.y,
  pt.time,
]

describe('PathGeometryCache', () => {
  it('builds cached chunks as line segments between consecutive points, never a PATH', () => {
    const { p, shapes } = fakeP5()
    const path = loopPath(300)
    new PathGeometryCache().draw(p, path, [{ color: '#f00', from: 0, to: 299 }], toScene)

    const cached = shapes.filter((s) => s.built)
    expect(cached).toHaveLength(1)
    expect(shapes.every((s) => s.kind === LINES)).toBe(true)

    const expected = path.points.slice(0, 257).flatMap((pt, i, all) =>
      i === 0
        ? []
        : [
            [all[i - 1].x, all[i - 1].y, all[i - 1].time],
            [pt.x, pt.y, pt.time],
          ]
    )
    expect(cached[0].vertices).toEqual(expected)
  })

  it('caches each color run on its own, drawing only the growing tail directly', () => {
    const { p, shapes, strokes } = fakeP5()
    const path = loopPath(100)
    const runs = [
      { color: '#f00', from: 0, to: 40 },
      { color: '#0f0', from: 40, to: 60 },
      { color: '#f00', from: 60, to: 99 },
    ]
    new PathGeometryCache().draw(p, path, runs, toScene)
    expect(shapes.map((s) => s.built)).toEqual([true, true, false])
    expect(strokes.filter((c) => c !== 0)).toEqual(['#f00', '#0f0', '#f00'])
  })

  it('draws dots as one tiny separate segment per point, joining none', () => {
    const { p, shapes } = fakeP5()
    const path = loopPath(300)
    const runs = [
      { color: '#f00', from: 0, to: 299 },
      { color: '#0f0', from: 299, to: 299 },
    ]
    new PathGeometryCache().draw(p, path, runs, toScene, true)
    expect(shapes.some((s) => s.built)).toBe(true)
    const drawn = new Set<number>()
    for (const { vertices } of shapes) {
      for (let i = 0; i < vertices.length; i += 2) {
        const [a, b] = [vertices[i], vertices[i + 1]]
        expect(b.slice(0, 2)).toEqual(a.slice(0, 2))
        expect(b[2] - a[2]).toBeCloseTo(0.001, 9)
        drawn.add(a[2])
      }
    }
    expect(drawn.size).toBe(300)
  })

  it('rebuilds instead of reusing cached lines when switched to dots', () => {
    const { p, shapes, freed } = fakeP5()
    const cache = new PathGeometryCache()
    const path = loopPath(300)
    const runs = [{ color: '#f00', from: 0, to: 299 }]
    cache.draw(p, path, runs, toScene)
    cache.draw(p, path, runs, toScene, true)
    expect(shapes.filter((s) => s.built)).toHaveLength(2)
    expect(freed()).toBe(1)
  })

  it('reuses settled chunks across frames and frees the ones a new code replaces', () => {
    const { p, shapes, freed } = fakeP5()
    const cache = new PathGeometryCache()
    const path = loopPath(100)
    const plain = [{ color: '#f00', from: 0, to: 99 }]
    const coded = [
      { color: '#f00', from: 0, to: 40 },
      { color: '#0f0', from: 40, to: 60 },
      { color: '#f00', from: 60, to: 99 },
    ]
    cache.draw(p, { ...path, points: path.points.slice(0, 61) }, coded.slice(0, 2), toScene)
    cache.draw(p, path, coded, toScene)
    expect(shapes.filter((s) => s.built)).toHaveLength(2)
    expect(freed()).toBe(0)
    cache.draw(p, path, plain, toScene)
    expect(freed()).toBe(2)
  })
})
