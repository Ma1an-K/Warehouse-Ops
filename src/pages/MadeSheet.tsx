import type { MadeGrid } from '../lib/manufacturedGrid'
import { sheetColumnWidths, sheetFontPt } from '../lib/madeSheetLayout'
import { formatDay } from '../lib/payweek'

/**
 * The printed sheet: the same grid the xlsx carries — `Products` then one column
 * per size, every cell ruled, blanks where nothing was made — rather than a
 * photograph of the app. It exists only on paper; on screen it is display:none,
 * and it is aria-hidden because it repeats the table beside it.
 */
export function MadeSheet({ grid, day }: { grid: MadeGrid; day: string }) {
  const widths = sheetColumnWidths(grid.sizes.length)

  return (
    <div className="print-sheet" aria-hidden="true"
      style={{ fontSize: `${sheetFontPt(grid.rows.length)}pt` }}>
      <p className="print-sheet-title">Manufactured — {formatDay(day)}</p>
      <table className="print-sheet-table">
        <colgroup>
          {widths.map((w, i) => <col key={i} style={{ width: w }} />)}
        </colgroup>
        <thead>
          <tr>
            <th>Products</th>
            {grid.sizes.map((s) => <th key={s} className="num">{s}</th>)}
          </tr>
        </thead>
        <tbody>
          {grid.rows.map((r) => (
            <tr key={r.product_id}>
              <td>{r.product_name}</td>
              {r.cells.map((c, i) => (
                <td key={grid.sizes[i]} className="num">{c === null ? '' : c}</td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
