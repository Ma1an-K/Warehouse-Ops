import { renderHook, act } from '@testing-library/react'
import { useDailyLock } from './useDailyLock'

beforeEach(() => localStorage.clear())

test('locked when last unlock is not today', () => {
  localStorage.setItem('ew_last_unlock', '2000-01-01')
  const { result } = renderHook(() => useDailyLock())
  expect(result.current.locked).toBe(true)
})

test('unlock stores today and clears lock', async () => {
  localStorage.setItem('ew_last_unlock', '2000-01-01')
  const verify = vi.fn().mockResolvedValue(true)
  const { result } = renderHook(() => useDailyLock(verify))
  await act(async () => { await result.current.unlock('1234') })
  expect(result.current.locked).toBe(false)
  expect(verify).toHaveBeenCalledWith('1234')
})
