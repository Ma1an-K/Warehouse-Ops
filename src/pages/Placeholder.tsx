export function Placeholder({ title }: { title: string }) {
  return (
    <div className="p-6">
      <h1 className="page-title">{title}</h1>
      <p className="muted">Coming soon.</p>
    </div>
  )
}
