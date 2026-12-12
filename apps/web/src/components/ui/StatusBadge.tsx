import { t } from '../../i18n/t';

export type StatusBadgeProps =
  | { state: 'loading' }
  | { state: 'ok'; version: string; commit?: string | null }
  | { state: 'error'; message: string };

const dotColor = {
  loading: 'bg-fg-subtle animate-pulse motion-reduce:animate-none',
  ok: 'bg-success',
  error: 'bg-danger',
} satisfies Record<StatusBadgeProps['state'], string>;

function label(props: StatusBadgeProps): string {
  switch (props.state) {
    case 'loading':
      return t('apiStatus.loading');
    case 'ok':
      // The commit tells which deploy is live (7 characters, like `git log --oneline`); the
      // package version never changes (0.0.0), so it only stands in where there's no commit.
      return t('apiStatus.ok', {
        build: props.commit ? props.commit.slice(0, 7) : `v${props.version}`,
      });
    case 'error':
      return t('apiStatus.error', { message: props.message });
  }
}

export function StatusBadge(props: StatusBadgeProps) {
  return (
    <span
      role="status"
      className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1 text-sm text-fg-muted"
    >
      <span aria-hidden="true" className={`size-2 rounded-full ${dotColor[props.state]}`} />
      {label(props)}
    </span>
  );
}
