import { describe, expect, it } from 'vitest'
import { clipBreaks, sanitizeBreaks, savedLineStyle, splitAtBreaks } from './lineBreaks'

const points = Array.from({ length: 10 }, (_, time) => ({ time }))
const run = (color: string, from: number, to: number) => ({ color, from, to })

describe('splitAtBreaks', () => {
  it('leaves runs alone without breaks', () => {
    const runs = [run('r', 0, 9)]
    expect(splitAtBreaks(runs, points)).toBe(runs)
  })

  it('drops the segment leading into each new line', () => {
    expect(splitAtBreaks([run('r', 0, 9)], points, [4, 7])).toEqual([
      run('r', 0, 3),
      run('r', 4, 6),
      run('r', 7, 9),
    ])
  })

  it('keeps colors when a code spans a break', () => {
    const runs = [run('r', 0, 2), run('g', 2, 6), run('r', 6, 9)]
    expect(splitAtBreaks(runs, points, [4])).toEqual([
      run('r', 0, 2),
      run('g', 2, 3),
      run('g', 4, 6),
      run('r', 6, 9),
    ])
  })

  it('adds no stray points when the color changes next to a break', () => {
    const runs = [run('r', 0, 4), run('g', 4, 9)]
    expect(splitAtBreaks(runs, points, [4])).toEqual([run('r', 0, 3), run('g', 4, 9)])
    expect(splitAtBreaks(runs, points, [5])).toEqual([run('r', 0, 4), run('g', 5, 9)])
  })

  it('keeps one-point lines, in the middle and at the end', () => {
    expect(splitAtBreaks([run('r', 0, 9)], points, [4, 5, 9])).toEqual([
      run('r', 0, 3),
      run('r', 4, 4),
      run('r', 5, 8),
      run('r', 9, 9),
    ])
  })
})

describe('saved values', () => {
  it('maps the old continuous setting, and prefers a valid line style', () => {
    expect(savedLineStyle({ isContinuousMode: true })).toBe('continuous')
    expect(savedLineStyle({ isContinuousMode: false })).toBe('dots')
    expect(savedLineStyle({ isContinuousMode: true, lineStyle: 'segmented' })).toBe('segmented')
    expect(savedLineStyle({ isContinuousMode: false, lineStyle: 'wavy' })).toBe('dots')
  })

  it('cleans and clips breaks', () => {
    expect(sanitizeBreaks([3, 'x', NaN, 1])).toEqual([1, 3])
    expect(sanitizeBreaks('nope')).toBeUndefined()
    expect(clipBreaks([1, 2, 3], 2)).toEqual([1, 2])
    expect(clipBreaks([1], 0.5)).toBeUndefined()
  })
})
