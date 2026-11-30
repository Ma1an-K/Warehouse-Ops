import { useState, type ReactNode } from 'react'
import { palletState, useSaveOrderPallets, useSetNoPallet, type Order } from '../../lib/orders'
import type { SavedPallet } from '../../lib/freight'
import { CardButton } from '../OrderCard'
import { MeasureDialog } from './MeasureDialog'

const plural = (n: number) => (n === 1 ? '1 pallet' : `${n} pallets`)

/**
 * What a Wrapped (or Booked) Order is going out on: No pallet, Measured or Not
 * measured, and a Chep tag when any pallet is Chep. Shown alike on the Orders
 * and Freight pages. `before` goes first in the same row, such as the Orders
 * page's Booked tag.
 */
export function PalletTags({ order, before }: { order: Order; before?: ReactNode }) {
  if (order.status !== 'wrapped' && order.status !== 'booked') return null
  const state = palletState(order)
  const pallets = order.freight?.pallets ?? []
  const chep = state !== 'no_pallet' && pallets.some((p) => p.type === 'chep')
  return (
    <p className="-mt-1 flex flex-wrap gap-1 px-3 pb-2" aria-label="pallets">
      {before}
      {state === 'no_pallet' && <span className="badge badge-neutral">No pallet</span>}
      {state === 'not_measured' && <span className="badge badge-warn">Not measured</span>}
      {state === 'measured' && <span className="badge badge-neutral">Measured · {plural(pallets.length)}</span>}
      {chep && <span className="badge badge-ok">Chep</span>}
    </p>
  )
}

const SAVE_FAILED = "Couldn't save. Try again."

/**
 * The one pallet button on a Wrapped Order, with its measuring form: Measure on
 * a pallet Order that isn't Measured, On a pallet on a No pallet Order, and
 * (where `correct` is set) Measurements to correct a Measured one. The form
 * can also turn a pallet Order into a No pallet one.
 */
export function PalletButton({ order, correct = false }: { order: Order; correct?: boolean }) {
  const [open, setOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const savePallets = useSaveOrderPallets()
  const setNoPallet = useSetNoPallet()
  if (order.status !== 'wrapped') return null
  const state = palletState(order)
  if (state === 'measured' && !correct) return null

  async function run(call: () => Promise<{ ok: boolean }>) {
    setError(null)
    try {
      const r = await call()
      if (r.ok) setOpen(false)
      else setError(SAVE_FAILED)
    } catch {
      setError(SAVE_FAILED)
    }
  }
  const save = (pallets: SavedPallet[]) => run(() => savePallets.mutateAsync({ orderId: order.id, pallets }))
  const label = state === 'no_pallet' ? 'On a pallet' : state === 'measured' ? 'Measurements' : 'Measure'

  return <>
    <CardButton onClick={() => { setError(null); setOpen(true) }} className={state === 'not_measured' ? 'btn-primary' : 'btn-secondary'}>
      {label}
    </CardButton>
    {open && (
      <MeasureDialog title={state === 'no_pallet' ? 'On a pallet' : 'Measure pallets'} customer={order.customer_name}
        initial={order.freight?.pallets ?? []} busy={savePallets.isPending || setNoPallet.isPending} error={error}
        onSave={save}
        // Back on a pallet, measured another time.
        onLater={state === 'no_pallet' ? () => save([]) : undefined}
        onNoPallet={state === 'no_pallet' ? undefined : () => run(() => setNoPallet.mutateAsync({ orderId: order.id, noPallet: true }))}
        onCancel={() => setOpen(false)} />
    )}
  </>
}
