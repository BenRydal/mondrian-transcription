import { describe, expect, it } from 'vitest'
import {
  clipCodes,
  codeCsv,
  codeSlotForKey,
  DEFAULT_CODE_DEFS,
  sanitizeCodeDefs,
  sanitizeCodeIntervals,
} from './codes'

describe('codeSlotForKey', () => {
  it('maps the top-row and numpad 1-6 to slots 0-5', () => {
    expect(codeSlotForKey('Digit1')).toBe(0)
    expect(codeSlotForKey('Digit6')).toBe(5)
    expect(codeSlotForKey('Numpad3')).toBe(2)
  })

  it('ignores other keys, including 7-9 and 0', () => {
    for (const code of ['Digit7', 'Digit9', 'Digit0', 'Numpad0', 'KeyG', 'Space']) {
      expect(codeSlotForKey(code)).toBeNull()
    }
  })
})

describe('sanitizeCodeDefs', () => {
  it('falls back to the defaults for anything missing or malformed', () => {
    expect(sanitizeCodeDefs(undefined)).toEqual(DEFAULT_CODE_DEFS)
    const defs = sanitizeCodeDefs([{ name: 'gesture', color: 'red' }, null])
    expect(defs).toHaveLength(6)
    expect(defs[0]).toEqual({ name: 'gesture', color: DEFAULT_CODE_DEFS[0].color })
    expect(defs[1]).toEqual(DEFAULT_CODE_DEFS[1])
  })
})

describe('sanitizeCodeIntervals', () => {
  it('keeps only well-formed intervals', () => {
    expect(
      sanitizeCodeIntervals([
        { slot: 0, start: 1, end: 2 },
        { slot: 6, start: 1, end: 2 },
        { slot: 1, start: 3, end: 3 },
        { slot: 1, start: NaN, end: 3 },
        null,
      ])
    ).toEqual([{ slot: 0, start: 1, end: 2 }])
    expect(sanitizeCodeIntervals([])).toBeUndefined()
    expect(sanitizeCodeIntervals('nope')).toBeUndefined()
  })
})

describe('clipCodes', () => {
  it('drops intervals after the time and shortens the one spanning it', () => {
    const codes = [
      { slot: 0, start: 1, end: 3 },
      { slot: 1, start: 5, end: 6 },
    ]
    expect(clipCodes(codes, 2)).toEqual([{ slot: 0, start: 1, end: 2 }])
    expect(clipCodes(codes, 1)).toBeUndefined()
    expect(clipCodes(undefined, 1)).toBeUndefined()
  })
})

describe('codeCsv', () => {
  const defs = sanitizeCodeDefs([{ name: 'gesture' }, { name: 'talk, loud' }, { name: '  ' }])

  it('writes code,start,end rows in time order using code names', () => {
    const csv = codeCsv(
      [
        { slot: 1, start: 4, end: 5.5 },
        { slot: 0, start: 1.234, end: 2 },
        { slot: 2, start: 6, end: 7 },
      ],
      defs
    )
    expect(csv.split('\n')).toEqual([
      'code,start,end',
      'gesture,1.23,2.00',
      '"talk, loud",4.00,5.50',
      'Code 3,6.00,7.00',
    ])
  })

  it('scales times like the movement file', () => {
    expect(codeCsv([{ slot: 0, start: 1, end: 2 }], defs, 10).split('\n')[1]).toBe(
      'gesture,10.00,20.00'
    )
  })
})
