import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { ConfirmDialog } from './ConfirmDialog'

function dialog(props: { busy?: boolean; irreversible?: boolean } = {}) {
  const onCancel = vi.fn()
  const onConfirm = vi.fn()
  const view = render(<ConfirmDialog title="Send out" body="This can't be undone." confirmLabel="Send out"
    onCancel={onCancel} onConfirm={onConfirm} {...props} />)
  return { onCancel, onConfirm, ...view }
}
const button = (name: string) => screen.getByRole('button', { name })

describe('ConfirmDialog', () => {
  it('for a step that cannot be undone, opens on Cancel, and Escape backs out', async () => {
    const { onCancel, onConfirm } = dialog({ irreversible: true })
    expect(button('Cancel')).toHaveFocus()
    await userEvent.keyboard('{Escape}')
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('while it is sending, neither Cancel nor Escape can close it', async () => {
    const { onCancel, onConfirm } = dialog({ irreversible: true, busy: true })
    expect(button('Cancel')).toBeDisabled()
    expect(button('Queued…')).toBeDisabled()
    // Escape pressed anywhere inside it.
    fireEvent.keyDown(button('Cancel'), { key: 'Escape' })
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    await userEvent.click(button('Cancel'))
    expect(onCancel).not.toHaveBeenCalled()
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('works again once the send is over', async () => {
    const { onCancel, rerender } = dialog({ irreversible: true, busy: true })
    rerender(<ConfirmDialog title="Send out" body="This can't be undone." confirmLabel="Send out" irreversible busy={false}
      onCancel={onCancel} onConfirm={() => {}} />)
    expect(button('Cancel')).toBeEnabled()
    await userEvent.click(button('Cancel'))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })

  it('without irreversible, Cancel still closes it while busy, so a request that hangs can be left', async () => {
    const { onCancel, onConfirm } = dialog({ busy: true })
    expect(button('Cancel')).toBeEnabled()
    expect(button('Queued…')).toBeDisabled()
    await userEvent.click(button('Cancel'))
    expect(onCancel).toHaveBeenCalledTimes(1)
    expect(onConfirm).not.toHaveBeenCalled()
  })

  it('without irreversible, Escape is left to the form inside, and Cancel is not focused first', async () => {
    const { onCancel } = dialog()
    expect(button('Cancel')).not.toHaveFocus()
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' })
    expect(onCancel).not.toHaveBeenCalled()
    await userEvent.click(button('Cancel'))
    expect(onCancel).toHaveBeenCalledTimes(1)
  })
})
