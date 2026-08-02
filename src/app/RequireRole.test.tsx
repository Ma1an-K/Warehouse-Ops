import { render, screen } from '@testing-library/react'
import { MemoryRouter, Routes, Route } from 'react-router-dom'
import { RequireRole } from './RequireRole'
import { AuthContext, type AppUser } from '../auth/useAuth'

function renderAs(role: AppUser['role']) {
  return render(
    <AuthContext.Provider value={{
      user: { id: '1', name: 'X', role }, role, status: 'authed',
      loginWithPin: async () => ({ ok: true }), logout: async () => {},
      verifyPin: async () => true,
    }}>
      <MemoryRouter initialEntries={['/sales']}>
        <Routes>
          <Route path="/" element={<div>home</div>} />
          <Route path="/sales" element={
            <RequireRole allow={['admin', 'owner']}><div>sales</div></RequireRole>} />
        </Routes>
      </MemoryRouter>
    </AuthContext.Provider>,
  )
}

test('employee is redirected away from sales', () => {
  renderAs('employee')
  expect(screen.getByText('home')).toBeInTheDocument()
})

test('admin sees sales', () => {
  renderAs('admin')
  expect(screen.getByText('sales')).toBeInTheDocument()
})
