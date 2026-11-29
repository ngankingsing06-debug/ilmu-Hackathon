/** Black bar on every demo screen (DESIGN.md §7, pic/07). `reset` is a Server Action. */
export function DemoBanner({ reset }: { reset: () => Promise<void> }) {
  return (
    <div className="demo-banner" role="status">
      <span>Demo store · sample data · resets hourly</span>
      <form action={reset}>
        <button type="submit">Reset now</button>
      </form>
    </div>
  );
}
