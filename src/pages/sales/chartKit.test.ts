import { formatCount } from '../../lib/sales'
import { niceAxis, slotLabel, ticksOf } from './chartKit'

describe('niceAxis', () => {
  test('every tick is a whole number, so the figure printed beside a line is the line', () => {
    for (const lines of [2, 3, 4, 5]) {
      for (let max = 1; max <= 3000; max += max < 200 ? 1 : 37) {
        const axis = niceAxis(max, lines)
        expect(Number.isInteger(axis.step)).toBe(true)
        expect(axis.top).toBeGreaterThanOrEqual(max)
        expect(axis.top % axis.step).toBe(0)
        // what the charts print for each tick is exactly where the tick is drawn
        for (const t of ticksOf(axis)) expect(formatCount(t)).toBe(t.toLocaleString('en-AU'))
      }
    }
  })

  test('a client with 12 orders is not put on an axis of 0, 2.5, 5, 7.5 printed as 0, 3, 5, 8', () => {
    // the order-pattern chart under a product and size filter: the busiest client placed 12 orders
    expect(niceAxis(12, 5)).toEqual({ top: 15, step: 5 })
    expect(ticksOf(niceAxis(12, 5))).toEqual([0, 5, 10, 15])
    // seven orders on the busiest day of a month
    expect(niceAxis(7, 3)).toEqual({ top: 10, step: 5 })
  })

  test('keeps the round steps it had where they were already whole', () => {
    expect(niceAxis(58, 3)).toEqual({ top: 60, step: 20 })
    expect(niceAxis(1536, 4)).toEqual({ top: 2000, step: 500 })
    expect(niceAxis(70, 3)).toEqual({ top: 75, step: 25 })
    expect(niceAxis(3, 3)).toEqual({ top: 4, step: 2 })
  })
})

describe('slotLabel', () => {
  // a month of days on a phone: 31 slots across 326px
  const width = 326, slot = width / 31

  test('a label that fits is centred on its own slot', () => {
    expect(slotLabel(30, slot, width, '0')).toEqual({ x: 30 * slot + slot / 2, anchor: 'middle' })
    expect(slotLabel(12, slot, width, '437')).toEqual({ x: 12 * slot + slot / 2, anchor: 'middle' })
  })

  test('today\'s "0" is never slid over yesterday\'s bar', () => {
    const at = slotLabel(30, slot, width, '0')
    // it used to be drawn at width − 14 = 312, the middle of slot 29
    expect(at.x).toBeGreaterThan(30 * slot)
    expect(at.x).toBeLessThanOrEqual(width)
  })

  test('a label too wide for the edge is pinned to its own slot\'s outer edge', () => {
    expect(slotLabel(30, slot, width, '24 Nov', 11)).toEqual({ x: width, anchor: 'end' })
    expect(slotLabel(0, slot, width, '25 Oct', 11)).toEqual({ x: 0, anchor: 'start' })
    expect(slotLabel(30, slot, width, '1,204')).toEqual({ x: width, anchor: 'end' })
  })
})
