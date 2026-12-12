import { cx } from './cx';

/**
 * A grey placeholder in the shape of content that is still loading. Hidden from screen readers:
 * the loading state is announced once, by whoever renders the skeletons.
 */
export function Skeleton({ className }: { className?: string }) {
  return (
    <div
      aria-hidden="true"
      className={cx('animate-pulse rounded-control bg-muted motion-reduce:animate-none', className)}
    />
  );
}
