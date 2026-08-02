import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { UsersPage } from './UsersPage'
import type { ManagedUser } from '../../lib/users'

const create = vi.fn().mockResolvedValue({ ok: true })
const setRole = vi.fn().mockResolvedValue(undefined)
const setPin = vi.fn().mockResolvedValue({ ok: true })
const setActive = vi.fn().mockResolvedValue(undefined)

const USERS: ManagedUser[] = [
  { id: 'u1', name: 'Owner', role: 'owner', active: true, pin: '0904', can_log_in: true },
  { id: 'u2', name: 'Sam', role: 'employee', active: true, pin: '4821', can_log_in: true },
  { id: 'u3', name: 'Old Hand', role: 'employee', active: false, pin: null, can_log_in: false },
]

let role: 'owner' | 'admin' | 'employee' = 'owner'
vi.mock('../../auth/useAuth', () => ({ useAuth: () => ({ user: { id: 'u1' }, role }) }))
vi.mock('../../lib/users', async (orig) => ({
  ...(await orig<typeof import('../../lib/users')>()),
  useManagedUsers: () => ({ data: USERS, isLoading: false, error: null }),
  useCreateUser: () => ({ mutateAsync: create, isPending: false }),
  useSetUserRole: () => ({ mutateAsync: setRole, isPending: false }),
  useSetUserPin: () => ({ mutateAsync: setPin, isPending: false }),
  useSetUserActive: () => ({ mutateAsync: setActive, isPending: false }),
}))

beforeEach(() => {
  role = 'owner'
  create.mockClear(); setRole.mockClear(); setPin.mockClear(); setActive.mockClear()
  setPin.mockResolvedValue({ ok: true })
})

test('PINs are masked until asked for', async () => {
  render(<UsersPage />)
  const cell = screen.getByLabelText('pin for Sam')
  expect(cell).toHaveTextContent('••••')
  expect(cell).not.toHaveTextContent('4821')

  await userEvent.click(screen.getByRole('button', { name: /show PIN for Sam/i }))
  expect(screen.getByLabelText('pin for Sam')).toHaveTextContent('4821')
})

test('a user with no readable PIN says so instead of showing nothing', () => {
  render(<UsersPage />)
  expect(screen.getByLabelText('pin for Old Hand')).toHaveTextContent('not set')
  expect(screen.getByText('Cannot sign in')).toBeInTheDocument()
})

test('creating a user sends the name, PIN and role', async () => {
  render(<UsersPage />)
  await userEvent.click(screen.getByRole('button', { name: /create user/i }))
  const dialog = within(screen.getByRole('dialog'))
  await userEvent.type(dialog.getByLabelText('name'), 'Nina')
  await userEvent.type(dialog.getByLabelText('pin'), '5566')
  await userEvent.click(dialog.getByRole('button', { name: 'Admin' }))
  await userEvent.click(dialog.getByRole('button', { name: /^create user$/i }))

  await waitFor(() => expect(create).toHaveBeenCalledWith({ name: 'Nina', pin: '5566', role: 'admin' }))
})

test('an owner is offered the owner role; an admin is not', async () => {
  const { unmount } = render(<UsersPage />)
  await userEvent.click(screen.getByRole('button', { name: /create user/i }))
  expect(within(screen.getByRole('dialog')).getByRole('button', { name: 'Owner' })).toBeInTheDocument()
  unmount()

  role = 'admin'
  render(<UsersPage />)
  await userEvent.click(screen.getByRole('button', { name: /create user/i }))
  expect(within(screen.getByRole('dialog')).queryByRole('button', { name: 'Owner' })).toBeNull()
})

test('an admin cannot manage another admin or an owner', () => {
  role = 'admin'
  render(<UsersPage />)
  // Sam is an employee, so an admin gets the controls…
  expect(screen.getByRole('group', { name: 'role for Sam' })).toBeInTheDocument()
  // …but the owner's row offers nothing to press.
  expect(screen.queryByRole('group', { name: 'role for Owner' })).toBeNull()
})

test('a rejected role change is explained rather than swallowed', async () => {
  setRole.mockRejectedValue(new Error('LAST_OWNER'))
  render(<UsersPage />)
  const ownerRow = within(screen.getByRole('group', { name: 'role for Owner' }))
  await userEvent.click(ownerRow.getByRole('button', { name: 'Employee' }))
  expect(await screen.findByRole('alert')).toHaveTextContent(/only owner left/i)
})

test('setting a PIN that is already taken says so and keeps the dialog open', async () => {
  setPin.mockResolvedValue({ ok: false, error_code: 'PIN_TAKEN' })
  render(<UsersPage />)
  await userEvent.click(screen.getAllByRole('button', { name: /change pin/i })[1])
  const dialog = within(screen.getByRole('dialog'))
  await userEvent.type(dialog.getByLabelText('new pin'), '0904')
  await userEvent.click(dialog.getByRole('button', { name: /^set pin$/i }))

  await waitFor(() => expect(dialog.getByRole('alert')).toHaveTextContent(/already in use/i))
  expect(dialog.getByLabelText('new pin')).toBeInTheDocument()
})

test('an employee is told this is not theirs to see', () => {
  role = 'employee'
  render(<UsersPage />)
  expect(screen.getByText(/only admins can manage users/i)).toBeInTheDocument()
})
