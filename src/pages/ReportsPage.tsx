import { useState } from 'react'
import { MadePage } from './MadePage'
import { TimesheetExport } from './TimesheetExport'

type View = 'manufacturing' | 'timesheets'

export function ReportsPage() {
  const [view, setView] = useState<View>('manufacturing')

  const pill = (v: View, label: string) => (
    <button type="button" onClick={() => setView(v)}
      className={`pill ${view === v ? 'pill-active' : ''}`}>
      {label}
    </button>
  )

  return (
    <div className="pb-8">
      {/* The printed sheet carries its own title, so the app's header stays off it. */}
      <div className="no-print page-head space-y-2">
        <h1 className="page-title">Reports</h1>
        <div className="flex gap-2">
          {pill('manufacturing', 'Manufacturing')}
          {pill('timesheets', 'Timesheets')}
        </div>
      </div>
      <div className="p-4">
        {view === 'manufacturing' ? <MadePage /> : <TimesheetExport />}
      </div>
    </div>
  )
}
