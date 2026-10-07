export type StatusBadgeProps =
  { state: 'loading' } | { state: 'ok'; version: string } | { state: 'error'; message: string };

const dotColor = {
  loading: 'bg-slate-400 animate-pulse',
  ok: 'bg-emerald-500',
  error: 'bg-red-500',
} satisfies Record<StatusBadgeProps['state'], string>;

function label(props: StatusBadgeProps): string {
  switch (props.state) {
    case 'loading':
      return 'Checking API…';
    case 'ok':
      return `API ok · v${props.version}`;
    case 'error':
      return `API unavailable: ${props.message}`;
  }
}

export function StatusBadge(props: StatusBadgeProps) {
  return (
    <span
      role="status"
      className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-3 py-1 text-sm text-slate-700"
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${dotColor[props.state]}`} />
      {label(props)}
    </span>
  );
}
