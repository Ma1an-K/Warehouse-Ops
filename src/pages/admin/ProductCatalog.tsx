import { useState } from 'react'
import { useProducts, type Company, type Product } from '../../lib/products'
import { ProductForm } from './ProductForm'

export function ProductCatalog({ company }: { company: Company }) {
  const { data: products, isLoading } = useProducts(company)
  const [editing, setEditing] = useState<Product | null>(null)
  const [creating, setCreating] = useState(false)

  if (creating) return <ProductForm company={company} onDone={() => setCreating(false)} />
  if (editing) return <ProductForm company={company} product={editing} onDone={() => setEditing(null)} />

  return (
    <div className="p-2">
      <button type="button" onClick={() => setCreating(true)}
        className="btn btn-primary btn-sm mb-3">+ Add product</button>
      {isLoading ? <p className="muted">Loading…</p> : (
        <ul className="divide-y">
          {(products ?? []).map((p) => (
            <li key={p.id}>
              <button type="button" onClick={() => setEditing(p)}
                className="flex w-full items-center gap-3 py-3 text-left">
                <span className="h-4 w-4 rounded-full border"
                  style={{ backgroundColor: p.colour_hex ?? 'transparent' }} />
                <span className="font-medium">{p.name}</span>
                {p.company === 'KC' && <span className="text-sm muted">{p.sizes.join(', ')}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
