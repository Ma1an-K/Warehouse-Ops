import { Route, Routes } from 'react-router-dom'
import { Placeholder } from '../pages/Placeholder'
import { RequireRole } from './RequireRole'
import { AdminSettings } from '../pages/admin/AdminSettings'
import { StockPage } from '../pages/StockPage'
import { OrdersPage } from '../pages/OrdersPage'
import { ManufacturingPage } from '../pages/ManufacturingPage'
import { ShiftsPage } from '../pages/ShiftsPage'
import { UploadOrderPage } from '../pages/UploadOrderPage'
import { ToManufacturePage } from '../pages/ToManufacturePage'
import { ReportsPage } from '../pages/ReportsPage'
import { KestrelHomePage } from '../pages/KestrelHomePage'
import { DashboardPage } from '../pages/DashboardPage'
import { SettingsPage } from '../pages/SettingsPage'

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<DashboardPage />} />
      <Route path="/orders" element={<OrdersPage />} />
      <Route path="/upload" element={<UploadOrderPage />} />
      <Route path="/to-manufacture" element={<ToManufacturePage />} />
      <Route path="/manufacturing" element={<ManufacturingPage />} />
      <Route path="/stock" element={<StockPage />} />
      <Route path="/shifts" element={<ShiftsPage />} />
      <Route path="/kestrel-home" element={<KestrelHomePage />} />
      <Route path="/settings" element={<SettingsPage />} />
      <Route path="/reports" element={
        <RequireRole allow={['admin', 'owner']}><ReportsPage /></RequireRole>
      } />
      <Route path="/sales" element={
        <RequireRole allow={['admin', 'owner']}><Placeholder title="Sales" /></RequireRole>
      } />
      <Route path="/admin" element={
        <RequireRole allow={['admin', 'owner']}><AdminSettings /></RequireRole>
      } />
    </Routes>
  )
}
