import { describe, expect, it } from 'vitest'
import {
  cleanPictureCode,
  gummyOf,
  gummyShapes,
  initialsOf,
  PICTURE_EMOJI,
  PICTURE_TONES,
  pictureCode,
  readPicture,
} from '../src/avatar.js'

describe('profile pictures', () => {
  it('reads and writes the codes', () => {
    expect(readPicture('i2')).toEqual({ kind: 'initials', tone: 2 })
    expect(readPicture('e4-17')).toEqual({ kind: 'emoji', tone: 4, emoji: 17 })
    expect(pictureCode({ kind: 'emoji', tone: 1, emoji: 0 })).toBe('e1-0')
    expect(pictureCode({ kind: 'gummy' })).toBeUndefined()
  })

  it('treats anything unknown as a Gummy', () => {
    for (const code of [
      undefined,
      null,
      '',
      'g',
      'i9',
      'i22',
      `e0-${PICTURE_EMOJI.length}`,
      'e9-1',
      'x',
      'i1 ',
      '<b>',
    ])
      expect(readPicture(code)).toEqual({ kind: 'gummy' })
    expect(cleanPictureCode('i1')).toBe('i1')
    expect(cleanPictureCode('i7')).toBeUndefined()
    expect(cleanPictureCode(42)).toBeUndefined()
  })

  it('gives an address the same Gummy whatever its case', () => {
    const a = '0xAdfC9e2b1F4d3a6E8c7b5D0e1F2a3B4c5D6eD469'
    expect(gummyOf(a)).toEqual(gummyOf(a.toLowerCase()))
    expect(gummyShapes(gummyOf(a)).length).toBeGreaterThan(5)
  })

  it('spreads people across every colour', () => {
    const seen = new Set<number>()
    for (let i = 0; i < 200; i++) seen.add(gummyOf(`0x${i.toString(16).padStart(40, '0')}`).tone)
    expect(seen.size).toBe(PICTURE_TONES.length)
  })

  it('takes initials from the first and last names', () => {
    expect(initialsOf('Mia Okafor')).toBe('MO')
    expect(initialsOf('  sam  ')).toBe('S')
    expect(initialsOf('Oluwaseun Adebayo-Williams')).toBe('OA')
    expect(initialsOf('')).toBe('?')
  })
})
