import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { CopyBox } from './CopyBox'

test('shows the text as it will be pasted, and copies it on request', async () => {
  const write = vi.fn().mockResolvedValue(undefined)
  Object.assign(navigator, { clipboard: { writeText: write } })
  render(<CopyBox label="Email body" text={'line one\nline two'} onClose={() => {}} />)

  expect(screen.getByLabelText(/email body/i)).toHaveValue('line one\nline two')
  await userEvent.click(screen.getByRole('button', { name: /^copy$/i }))
  expect(write).toHaveBeenCalledWith('line one\nline two')
  expect(await screen.findByText(/copied/i)).toBeInTheDocument()
})

test('a clipboard the browser will not give us is not a dead end', async () => {
  Object.assign(navigator, { clipboard: { writeText: vi.fn().mockRejectedValue(new Error('denied')) } })
  render(<CopyBox label="Email body" text="x" onClose={() => {}} />)
  await userEvent.click(screen.getByRole('button', { name: /^copy$/i }))
  // The text is still on screen and selectable by hand, which is the fallback.
  expect(await screen.findByText(/select the text and copy it/i)).toBeInTheDocument()
})

test('closes when asked', async () => {
  const onClose = vi.fn()
  render(<CopyBox label="Email body" text="x" onClose={onClose} />)
  await userEvent.click(screen.getByRole('button', { name: /close/i }))
  expect(onClose).toHaveBeenCalled()
})

test('a strong phrase shows in bold and is copied as rich text beside the plain', async () => {
  const write = vi.fn().mockResolvedValue(undefined)
  class Item {
    parts: Record<string, Blob>
    constructor(parts: Record<string, Blob>) { this.parts = parts }
  }
  vi.stubGlobal('ClipboardItem', Item)
  Object.assign(navigator, { clipboard: { write, writeText: vi.fn() } })
  render(<CopyBox label="Email body" strong="IN FULL"
    text={'Paying $10.00 IN FULL\n\nA <b> & co'} onClose={() => {}} />)

  const box = screen.getByLabelText(/email body/i)
  expect(box.textContent).toBe('Paying $10.00 IN FULL\n\nA <b> & co')
  expect(box.querySelector('b')).toHaveTextContent('IN FULL')

  await userEvent.click(screen.getByRole('button', { name: /^copy$/i }))
  const parts = (write.mock.calls[0][0][0] as Item).parts
  expect(await parts['text/plain'].text()).toBe('Paying $10.00 IN FULL\n\nA <b> & co')
  expect(await parts['text/html'].text())
    .toBe('<div>Paying $10.00 <b>IN FULL</b><br><br>A &lt;b&gt; &amp; co</div>')
  vi.unstubAllGlobals()
})
