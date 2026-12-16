import { describe, expect, it } from 'vitest'
import { parseYesNo } from './driving'
import { addMinutes, minutesBetween, sourceTag, splitHeadline } from './format'
import { toSpeech } from './voice/types'

describe('spoken confirmation', () => {
  it.each(['yes', 'Yes.', 'yeah', 'yep sure', 'ok', 'Okay!', 'go ahead', 'do it', "let's go"])('"%s" is yes', (t) => {
    expect(parseYesNo(t)).toBe('yes')
  })
  it.each(['no', 'No.', 'nope', 'not now', 'cancel', "don't", 'never mind', 'stop'])('"%s" is no', (t) => {
    expect(parseYesNo(t)).toBe('no')
  })
  it.each(['maybe', 'what?', 'how far is it', '', 'I said no way yes'])('"%s" is neither: the app asks again', (t) => {
    expect(parseYesNo(t)).toBeNull()
  })
  it('a "no" wins over a later "yes"', () => {
    expect(parseYesNo('no, yes')).toBe('no')
  })
})

describe('speech text', () => {
  it('reads zone names and ranges naturally', () => {
    expect(toSpeech('Penn Station/Madison Sq West, 9–10 PM')).toBe('Penn Station, Madison Square West, 9 to 10 PM')
    expect(toSpeech('It was 2.8 mi, ~$11.10')).toBe('It was 2.8 miles, about $11.10')
  })
})

describe('format helpers', () => {
  it('source tag matches the mockup style', () => {
    expect(sourceTag('past trip records: past Friday trips, 9–10 PM (3 Fridays)')).toBe('From past Friday trips, 9–10 PM')
    expect(sourceTag('past trip records: past Friday trips, 9–10 PM (3 Fridays) · events calendar'))
      .toBe('From past Friday trips, 9–10 PM · events calendar')
    expect(sourceTag(null)).toBeNull()
  })
  it('splits a short first sentence into a headline', () => {
    expect(splitHeadline('Midtown East. It is 12 minutes away.')).toEqual(['Midtown East.', 'It is 12 minutes away.'])
    const long = 'Meatpacking/West Village West, about 17 minutes away, usually busier than here on past Fridays.'
    expect(splitHeadline(long)).toEqual(['', long])
  })
  it('demo clock arithmetic', () => {
    expect(addMinutes('2026-11-27T21:20', 15)).toBe('2026-11-27T21:35')
    expect(addMinutes('2026-11-27T23:55', 10)).toBe('2026-11-28T00:05')
    expect(minutesBetween('2026-11-27T21:20', '2026-11-27T21:50')).toBe(30)
  })
})
