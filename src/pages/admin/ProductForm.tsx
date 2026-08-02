import { useState } from 'react'
import { HexColorPicker } from 'react-colorful'
import { useCreateProduct, useDeleteProduct, useUpdateProduct, type Company, type Product, type RpcResult } from '../../lib/products'

const SIZES = ['500ml', '750ml', '1L', '5L', '10L', '20L']
const MESSAGES: Record<string, string> = {
  NAME_REQUIRED: 'Name is required.',
  NAME_TAKEN: 'That name is already taken.',
  BAD_COLOUR: 'Colour must be a hex value like #1188ff.',
  BAD_SIZE: 'That size is not valid.',
  NOT_FOUND: 'That product no longer exists.',
  SIZES_REQUIRED: 'Pick at least one size.',
  SIZE_IN_USE: 'Cannot remove a size that is in use',
  PRODUCT_IN_USE: 'Cannot delete a product that is in use',
  EM_HAS_NO_SIZES: 'Enzyme Magic products have no sizes.',
  FORBIDDEN: 'You do not have permission.',
}
function message(r: RpcResult) {
  const base = MESSAGES[r.error_code ?? ''] ?? 'Something went wrong.'
  return r.detail ? `${base} (${r.detail})` : base
}

export function ProductForm({ company, product, onDone }: { company: Company; product?: Product; onDone: () => void }) {
  const [name, setName] = useState(product?.name ?? '')
  const [colour, setColour] = useState(product?.colour_hex ?? '')
  const [sizes, setSizes] = useState<string[]>(product?.sizes ?? [])
  const [error, setError] = useState<string | null>(null)
  const create = useCreateProduct(); const update = useUpdateProduct(); const del = useDeleteProduct()
  const editing = !!product

  const toggle = (s: string) => setSizes((cur) => (cur.includes(s) ? cur.filter((x) => x !== s) : [...cur, s]))

  async function save() {
    setError(null)
    try {
      let r: RpcResult
      if (editing) {
        const add = sizes.filter((s) => !product!.sizes.includes(s))
        const remove = product!.sizes.filter((s) => !sizes.includes(s))
        r = await update.mutateAsync({ id: product!.id, company, name, colour_hex: colour, add_sizes: add, remove_sizes: remove })
      } else {
        r = await create.mutateAsync({ name, company, colour_hex: colour || null, sizes })
      }
      if (r.ok) onDone(); else setError(message(r))
    } catch {
      setError('Something went wrong — please try again.')
    }
  }
  async function remove() {
    if (!globalThis.confirm('Delete this product? It will be hidden but kept for history.')) return
    setError(null)
    try {
      const r = await del.mutateAsync({ id: product!.id, company })
      if (r.ok) onDone(); else setError(message(r))
    } catch {
      setError('Something went wrong — please try again.')
    }
  }

  return (
    <div className="space-y-4 p-4">
      <label className="block">
        <span className="text-sm">Name</span>
        <input aria-label="name" value={name} onChange={(e) => setName(e.target.value)}
          className="field mt-1 w-full" />
      </label>
      <div>
        <span className="text-sm">Colour (optional)</span>
        <HexColorPicker color={colour || '#888888'} onChange={setColour} />
        <div className="mt-2 flex items-center gap-2">
          <input aria-label="colour hex" value={colour} onChange={(e) => setColour(e.target.value)}
            placeholder="#RRGGBB" className="rounded border p-1 text-sm" />
          <button type="button" onClick={() => setColour('')} className="text-sm muted">Clear</button>
        </div>
      </div>
      {company === 'EW' && (
        <fieldset>
          <legend className="text-sm">Sizes</legend>
          <div className="mt-1 flex flex-wrap gap-3">
            {SIZES.map((s) => (
              <label key={s} className="flex items-center gap-1">
                <input type="checkbox" name={s} aria-label={s} checked={sizes.includes(s)} onChange={() => toggle(s)} />
                {s}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      {error && <p className="text-[var(--danger)]">{error}</p>}
      <div className="flex gap-3">
        <button type="button" onClick={save} disabled={create.isPending || update.isPending}
          className="btn btn-primary">Save</button>
        {editing && <button type="button" onClick={remove} disabled={del.isPending}
          className="rounded px-4 py-2 text-[var(--danger)]">Delete</button>}
        <button type="button" onClick={onDone} className="btn btn-ghost">Cancel</button>
      </div>
    </div>
  )
}
