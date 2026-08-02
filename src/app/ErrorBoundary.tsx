import { Component, type ErrorInfo, type ReactNode } from 'react'

type State = { error: Error | null; stack: string | null }

/**
 * A crash on a warehouse floor must not be a white screen. This keeps the app
 * on screen, says what broke, and offers the two ways out — go back to what you
 * were doing, or reload.
 */
export class ErrorBoundary extends Component<{ children: ReactNode }, State> {
  state: State = { error: null, stack: null }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    // Kept in the console too, where the full stack is copyable.
    console.error('Enzyme Wizard crashed:', error, info.componentStack)
    this.setState({ stack: info.componentStack ?? null })
  }

  render() {
    const { error, stack } = this.state
    if (!error) return this.props.children

    return (
      <div className="mx-auto max-w-lg space-y-4 p-4">
        <h1 className="page-title">Something went wrong</h1>
        <p className="muted">
          The screen you opened could not be shown. Nothing you had saved is affected.
        </p>

        <div className="card space-y-2 p-3">
          <p className="section-label">What broke</p>
          <p className="text-sm font-medium text-[var(--danger)]">{error.message || String(error)}</p>
          {stack && (
            <details>
              <summary className="cursor-pointer text-sm muted">Technical detail</summary>
              <pre className="mt-2 overflow-x-auto whitespace-pre-wrap text-xs muted">{stack}</pre>
            </details>
          )}
        </div>

        <div className="flex gap-3">
          <button type="button" onClick={() => this.setState({ error: null, stack: null })}
            className="btn btn-secondary">Try again</button>
          <button type="button" onClick={() => window.location.reload()}
            className="btn btn-primary">Reload the app</button>
        </div>
      </div>
    )
  }
}
