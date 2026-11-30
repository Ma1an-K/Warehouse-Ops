import { useEffect, useRef, useState } from 'react'

const FALLBACK_WIDTH = 640

/** A chart is drawn at its real pixel size, so type never scales with the box. */
export function useWidth(fallback = FALLBACK_WIDTH) {
  const ref = useRef<HTMLDivElement>(null)
  const [width, setWidth] = useState(fallback)
  useEffect(() => {
    const el = ref.current
    if (!el || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(([entry]) => {
      const w = Math.round(entry.contentRect.width)
      if (w > 0) setWidth(w)
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])
  return { ref, width }
}

/**
 * A round top for an axis that starts at zero, and the step between its reference lines.
 * The step is always a whole number: every axis here counts orders or boxes and prints
 * its ticks as whole numbers, so a step of 2.5 would print "3" beside the line for 2.5.
 */
export function niceAxis(max: number, lines = 3): { top: number; step: number } {
  if (max <= 4) return { top: 4, step: 2 }
  const rough = max / lines
  const pow = 10 ** Math.floor(Math.log10(rough))
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough && Number.isInteger(s)) ?? Math.ceil(rough)
  return { top: Math.ceil(max / step) * step, step }
}

export const ticksOf = ({ top, step }: { top: number; step: number }): number[] => {
  const out: number[] = []
  for (let v = 0; v <= top + step / 1000; v += step) out.push(v)
  return out
}

/** Plex Sans runs a little over half its size per character; close enough to decide what fits. */
const CHAR = 0.54

export const textWidth = (text: string, size = 12): number => text.length * size * CHAR

/**
 * Where a label for slot `i` of a row of equal slots goes: centred on its slot,
 * unless that would run it off the chart, in which case it is pinned to its own
 * slot's outer edge. It is never slid sideways to a spot over a neighbouring slot,
 * where a "0" for today would sit on top of yesterday's bar.
 */
export function slotLabel(i: number, slot: number, width: number, text: string, size = 12): { x: number; anchor: 'start' | 'middle' | 'end' } {
  const centre = i * slot + slot / 2
  const half = textWidth(text, size) / 2
  if (centre + half > width) return { x: Math.min(width, (i + 1) * slot), anchor: 'end' }
  if (centre - half < 0) return { x: Math.max(0, i * slot), anchor: 'start' }
  return { x: centre, anchor: 'middle' }
}

/** SVG text does not wrap or clip itself: cut a label to the room it has. */
export function clip(text: string, px: number, size = 12): string {
  const fit = Math.max(3, Math.floor(px / (size * CHAR)))
  return text.length <= fit ? text : `${text.slice(0, fit - 1).trimEnd()}…`
}

/** Break a name over a few short lines for a narrow column heading. */
export function wrap(text: string, px: number, lines: number, size = 11): string[] {
  const fit = Math.max(3, Math.floor(px / (size * CHAR)))
  const words = text.split(/(?<=[/-])|\s+/).filter(Boolean)
  const out: string[] = []
  let line = ''
  for (const word of words) {
    const joined = line === '' ? word : /[/-]$/.test(line) ? line + word : `${line} ${word}`
    if (joined.length <= fit || line === '') line = joined
    else { out.push(line); line = word }
  }
  if (line) out.push(line)
  const kept = out.slice(0, lines).map((l) => (l.length > fit ? `${l.slice(0, fit - 1)}…` : l))
  if (out.length > lines) kept[lines - 1] = `${kept[lines - 1].slice(0, Math.max(1, fit - 1)).replace(/…$/, '')}…`
  return kept
}

/** How a chosen client is passed around: its key, or null for nobody. */
export type Selection = { selected: string | null; onSelect: (key: string | null) => void }

/** Choosing the chosen client again lets go of it. */
export const toggle = (selected: string | null, key: string): string | null => (selected === key ? null : key)
