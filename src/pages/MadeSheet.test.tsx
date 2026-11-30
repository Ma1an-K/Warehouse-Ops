import { render, screen } from '@testing-library/react'
import { MadeSheet } from './MadeSheet'
import type { MadeGrid } from '../lib/manufacturedGrid'

const grid: MadeGrid = {
  sizes: ['500ml', '750ml', '1L', '5L', '10L', '20L'],
  rows: [
    { product_id: 'p1', product_name: 'Citrus Degreaser', cells: [null, null, null, null, null, null] },
    { product_id: 'p2', product_name: 'Grease Trap Wash', cells: [null, null, null, null, 6, null] },
    { product_id: 'p3', product_name: 'Neutral Floor Wash', cells: [null, null, null, 8, null, 1] },
  ],
  total: 15,
}

test('carries the workbook layout: Products, then a column per size', () => {
  const { container } = render(<MadeSheet grid={grid} day="2026-07-30" />)
  // queried structurally, not by role: the sheet is aria-hidden by design
  const heads = [...container.querySelectorAll('thead th')].map((th) => th.textContent)
  expect(heads).toEqual(['Products', '500ml', '750ml', '1L', '5L', '10L', '20L'])
})

test('a product with nothing made keeps its row, with blank cells rather than zeroes', () => {
  const { container } = render(<MadeSheet grid={grid} day="2026-07-30" />)
  const rows = container.querySelectorAll('tbody tr')
  expect(rows).toHaveLength(3)
  const cells = [...rows[0].querySelectorAll('td')].slice(1).map((td) => td.textContent)
  expect(cells).toEqual(['', '', '', '', '', ''])
  const made = [...rows[2].querySelectorAll('td')].slice(1).map((td) => td.textContent)
  expect(made).toEqual(['', '', '', '8', '', '1'])
})

test('the sheet titles itself with the day it covers', () => {
  const { container } = render(<MadeSheet grid={grid} day="2026-07-30" />)
  expect(container.querySelector('.print-sheet-title')).toHaveTextContent('Thu 30 Jul')
})

test('the type is sized from the row count so the grid lands on one page', () => {
  const { container } = render(<MadeSheet grid={grid} day="2026-07-30" />)
  expect(container.querySelector<HTMLElement>('.print-sheet')!.style.fontSize).toBe('11pt')

  const many = { ...grid, rows: Array.from({ length: 40 }, (_, i) => ({ ...grid.rows[0], product_id: `p${i}` })) }
  const { container: big } = render(<MadeSheet grid={many} day="2026-07-30" />)
  expect(parseFloat(big.querySelector<HTMLElement>('.print-sheet')!.style.fontSize)).toBeLessThan(11)
})

test('it is hidden from assistive tech, being a second copy of the table on screen', () => {
  const { container } = render(<MadeSheet grid={grid} day="2026-07-30" />)
  expect(container.querySelector('.print-sheet')).toHaveAttribute('aria-hidden', 'true')
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})
