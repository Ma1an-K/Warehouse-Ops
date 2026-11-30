import { Route, Routes } from 'react-router-dom'
import { RequireRole } from './RequireRole'
import { AdminSettings } from '../pages/admin/AdminSettings'
import { StockPage } from '../pages/StockPage'
import { StockCheckPage } from '../pages/StockCheckPage'
import { StockChecksPage } from '../pages/StockChecksPage'
import { OrdersPage } from '../pages/OrdersPage'
import { FreightPage } from '../pages/FreightPage'
import { ManufacturingPage } from '../pages/ManufacturingPage'
import { ManufacturingLogPage } from '../pages/ManufacturingLogPage'
import { ShiftsPage } from '../pages/ShiftsPage'
import { UploadOrderPage } from '../pages/UploadOrderPage'
import { ToManufacturePage } from '../pages/ToManufacturePage'
import { ReportsPage } from '../pages/ReportsPage'
import { KestrelHomePage } from '../pages/KestrelHomePage'
import { DashboardPage } from '../pages/DashboardPage'
import { SettingsPage } from '../pages/SettingsPage'
import { SalesPage } from '../pages/SalesPage'

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<DashboardPage />} />
      <Route path="/orders" element={<OrdersPage />} />
      {/* Every staff member, not just the Freight manager: anyone can cover for him. */}
      <Route path="/freight" element={<FreightPage />} />
      <Route path="/upload" element={<UploadOrderPage />} />
      <Route path="/to-manufacture" element={<ToManufacturePage />} />
      <Route path="/manufacturing" element={<ManufacturingPage />} />
      <Route path="/manufacturing-log" element={<ManufacturingLogPage />} />
      <Route path="/stock" element={<StockPage />} />
      <Route path="/stock/check" element={<StockCheckPage />} />
      <Route path="/stock/checks" element={<StockChecksPage />} />
      <Route path="/shifts" element={<ShiftsPage />} />
      <Route path="/kestrel-home" element={<KestrelHomePage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="/reports" element={
        <RequireRole allow={['admin', 'owner']}><ReportsPage /></RequireRole>
      } />
      <Route path="/sales" element={
        <RequireRole allow={['admin', 'owner']}><SalesPage /></RequireRole>
      } />
      <Route path="/admin" element={
        <RequireRole allow={['admin', 'owner']}><AdminSettings /></RequireRole>
      } />
    </Routes>
  )
}
