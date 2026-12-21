import { describe, expect, it } from 'vitest'
import {
  addCodeDef,
  clipCodes,
  codeCsv,
  codeSlotForKey,
  codesNeeded,
  DEFAULT_CODE_DEFS,
  MAX_CODES,
  parseCodeCsv,
  placeCodeNames,
  resolveImportedCodes,
  sanitizeCodeDefs,
  sanitizeCodeIntervals,
} from './codes'

describe('codeSlotForKey', () => {
  it('maps the top-row and numpad 1-9 to slots 0-8', () => {
    expect(codeSlotForKey('Digit1')).toBe(0)
    expect(codeSlotForKey('Digit9')).toBe(8)
    expect(codeSlotForKey('Numpad3')).toBe(2)
  })

  it('ignores keys past the last defined code', () => {
    expect(codeSlotForKey('Digit3', 3)).toBe(2)
    expect(codeSlotForKey('Digit4', 3)).toBeNull()
  })

  it('ignores other keys, including 0', () => {
    for (const code of ['Digit0', 'Numpad0', 'KeyG', 'Space']) {
      expect(codeSlotForKey(code)).toBeNull()
    }
  })
})

describe('sanitizeCodeDefs', () => {
  it('falls back to the defaults for anything missing or malformed', () => {
    expect(sanitizeCodeDefs(undefined)).toEqual(DEFAULT_CODE_DEFS)
    const defs = sanitizeCodeDefs([{ name: 'gesture', color: 'red' }, null])
    expect(defs).toHaveLength(2)
    expect(defs[0]).toEqual({ name: 'gesture', color: DEFAULT_CODE_DEFS[0].color })
    expect(defs[1]).toEqual(DEFAULT_CODE_DEFS[1])
  })

  it('keeps as many codes as were saved, up to one per key', () => {
    expect(DEFAULT_CODE_DEFS).toHaveLength(3)
    expect(sanitizeCodeDefs(Array(6).fill({}))).toHaveLength(6)
    expect(sanitizeCodeDefs(Array(12).fill({}))).toHaveLength(MAX_CODES)
  })

  it('adds back definitions for codes that paths still use', () => {
    const paths = [{}, { codes: [{ slot: 4, start: 0, end: 1 }] }]
    const defs = sanitizeCodeDefs([{ name: 'gesture' }], codesNeeded(paths))
    expect(defs.map((d) => d.name)).toEqual(['gesture', 'Code 2', 'Code 3', 'Code 4', 'Code 5'])
  })
})

describe('addCodeDef', () => {
  it('adds codes with distinct colors until every key has one', () => {
    let defs = [...DEFAULT_CODE_DEFS]
    for (let i = 0; i < 10; i++) defs = addCodeDef(defs)
    expect(defs).toHaveLength(MAX_CODES)
    expect(new Set(defs.map((d) => d.color)).size).toBe(MAX_CODES)
    expect(defs[8].name).toBe('Code 9')
  })
})

describe('sanitizeCodeIntervals', () => {
  it('keeps only well-formed intervals', () => {
    expect(
      sanitizeCodeIntervals([
        { slot: 0, start: 1, end: 2 },
        { slot: 9, start: 1, end: 2 },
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

describe('parseCodeCsv', () => {
  it('reads quoted names and leaves out unusable rows', () => {
    const rows = [
      '"a, ""b""",1.00,2.00',
      'talk,3,4',
      'talk,5,5',
      ',1,2',
      'talk,x,2',
      'talk,-1,2',
      'talk,1:30,2:15',
      'talk,,5',
      '',
    ]
    expect(parseCodeCsv(['code,start,end', ...rows].join('\r\n'))).toEqual([
      { name: 'a, "b"', start: 1, end: 2 },
      { name: 'talk', start: 3, end: 4 },
    ])
  })
})

describe('placeCodeNames', () => {
  const place = (current: string[], names: string[]) => {
    const { defs, slots } = placeCodeNames(
      sanitizeCodeDefs(current.map((name) => ({ name }))),
      new Set(names)
    )
    return { names: defs.map((d) => d.name), slots: Object.fromEntries(slots) }
  }

  it('matches names, then takes unrenamed codes, then adds', () => {
    expect(place(['Code 1', 'talk', 'mine'], ['gesture', 'talk', 'point'])).toEqual({
      names: ['gesture', 'talk', 'mine', 'point'],
      slots: { talk: 1, gesture: 0, point: 3 },
    })
  })

  it('keeps default names on their own keys', () => {
    expect(place(['Code 1', 'Code 2', 'Code 3'], ['Code 5'])).toEqual({
      names: ['Code 1', 'Code 2', 'Code 3', 'Code 4', 'Code 5'],
      slots: { 'Code 5': 4 },
    })
  })

  it('replaces codes the import does not use when full, and drops names past the limit', () => {
    const current = Array.from({ length: 9 }, (_, i) => `mine ${i}`)
    const full = place(current, ['mine 0', 'new'])
    expect(full.names.slice(0, 3)).toEqual(['mine 0', 'new', 'mine 2'])
    expect(full.names).toHaveLength(MAX_CODES)

    const tooMany = placeCodeNames([], new Set(Array.from({ length: 11 }, (_, i) => `n${i}`)))
    expect(tooMany.slots.size).toBe(MAX_CODES)
    expect(tooMany.defs).toHaveLength(MAX_CODES)
  })
})

describe('resolveImportedCodes', () => {
  it('turns names into slots and leaves uncoded paths alone', () => {
    const { paths, defs, leftOut } = resolveImportedCodes(
      [{ name: 'Teacher', codes: [{ name: 'gesture', start: 1, end: 2 }] }, { name: 'Aide' }],
      sanitizeCodeDefs([{ name: 'talk' }, { name: 'gesture' }])
    )
    expect(paths).toEqual([
      { name: 'Teacher', codes: [{ slot: 1, start: 1, end: 2 }] },
      { name: 'Aide', codes: undefined },
    ])
    expect(defs.map((d) => d.name)).toEqual(['talk', 'gesture'])
    expect(leftOut).toBe(0)
  })

  it('counts codes past the limit, and a path left with none is uncoded', () => {
    const codes = Array.from({ length: 9 }, (_, i) => ({ name: `n${i}`, start: i, end: i + 1 }))
    const { paths, leftOut } = resolveImportedCodes(
      [{ codes }, { codes: [{ name: 'extra', start: 0, end: 1 }] }],
      []
    )
    expect(paths[0].codes).toHaveLength(MAX_CODES)
    expect(paths[1].codes).toBeUndefined()
    expect(leftOut).toBe(1)
  })
})
