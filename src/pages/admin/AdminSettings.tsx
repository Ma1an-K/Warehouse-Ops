import { useState } from 'react'
import { ProductCatalog } from './ProductCatalog'
import { UsersPage } from './UsersPage'
import type { Company } from '../../lib/products'

type Tab = 'users' | Company
export function AdminSettings() {
  const [tab, setTab] = useState<Tab>('users')
  const pill = (t: Tab, label: string) => (
    <button type="button" onClick={() => setTab(t)}
      className={`pill ${tab === t ? 'pill-active' : ''}`}>{label}</button>
  )
  return (
    <div className="pb-8">
      <div className="page-head space-y-2">
        <h1 className="page-title">Admin settings</h1>
        <div className="flex flex-wrap gap-2">
          {pill('users', 'Users')}
          {pill('EW', 'Enzyme Wizard')}
          {pill('EM', 'Enzyme Magic')}
        </div>
      </div>
      <div className="p-2">
        {/* Keyed by company: switching tabs remounts the catalogue, so a product
            form left open on Enzyme Wizard cannot linger over Enzyme Magic. */}
        {tab === 'users'
          ? <UsersPage />
          : <ProductCatalog key={tab} company={tab} />}
      </div>
    </div>
  )
}
