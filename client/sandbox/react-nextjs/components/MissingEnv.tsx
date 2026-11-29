// SidekickDB: sandbox pages read third-party test accounts from .env instead
// of using upstream's; this is what a page shows when one is not set.
export function MissingEnv({ names }: { names: string[] }) {
  return (
    <div className="rounded border border-yellow-200 bg-yellow-50 p-2 text-sm">
      Set{' '}
      {names.map((n, i) => (
        <span key={n}>
          {i > 0 ? ' and ' : ''}
          <code>{n}</code>
        </span>
      ))}{' '}
      in this sandbox's <code>.env</code> to try this.
    </div>
  );
}
