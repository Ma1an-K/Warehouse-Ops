import { Fragment, useState } from 'react'

const escapeHtml = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

/** The text as an email client wants it: line breaks kept, the phrase in bold. */
function asHtml(text: string, strong: string): string {
  const body = text.split(strong).map(escapeHtml).join(`<b>${escapeHtml(strong)}</b>`)
  return `<div>${body.replace(/\n/g, '<br>')}</div>`
}

/**
 * Text meant to leave the app by hand: shown exactly as it will be pasted, with
 * one tap to copy it. Read-only rather than editable — an edit here would be
 * lost the moment the box closes, which is worse than not offering one.
 *
 * `strong` is a phrase to show in bold wherever it occurs. It is copied as rich
 * text beside the plain text, so an email keeps the bold and a plain-text field
 * still gets the words.
 */
export function CopyBox({ label, text, strong, onClose }: {
  label: string
  text: string
  strong?: string
  onClose: () => void
}) {
  const [said, setSaid] = useState('')

  const copy = async () => {
    try {
      if (strong && typeof ClipboardItem !== 'undefined' && navigator.clipboard.write) {
        await navigator.clipboard.write([new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          'text/html': new Blob([asHtml(text, strong)], { type: 'text/html' }),
        })])
      } else {
        await navigator.clipboard.writeText(text)
      }
      setSaid('Copied.')
    } catch {
      // Permissions, an insecure origin, an older browser. The text is on screen
      // either way, so say what to do rather than fail silently.
      setSaid('Select the text and copy it — the browser would not do it for us.')
    }
  }

  return (
    <section className="card space-y-2 p-3">
      <div className="flex items-center gap-2">
        <p className="field-label">{label}</p>
        <button type="button" onClick={onClose} className="btn btn-ghost btn-sm ml-auto">Close</button>
      </div>
      {strong ? (
        // A textarea cannot show bold, and selecting this by hand carries the bold too.
        <div role="textbox" aria-label={label} aria-readonly="true" aria-multiline="true" tabIndex={0}
          className="field max-h-[30rem] w-full overflow-y-auto whitespace-pre-wrap font-mono text-sm">
          {text.split(strong).map((part, i) => (
            <Fragment key={i}>{i > 0 && <b>{strong}</b>}{part}</Fragment>
          ))}
        </div>
      ) : (
        <textarea aria-label={label} value={text} readOnly rows={Math.min(20, text.split('\n').length + 1)}
          className="field w-full font-mono text-sm" />
      )}
      <div className="flex items-center gap-2">
        <button type="button" onClick={copy} className="btn btn-primary btn-sm">Copy</button>
        {said && <span role="status" className="text-sm muted">{said}</span>}
      </div>
    </section>
  )
}
