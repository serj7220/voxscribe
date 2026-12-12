import { cx } from './cx';

export interface SpinnerProps {
  /**
   * Said by screen readers (`role="status"`). Leave it out when the text next to the spinner
   * already says what is happening — then the spinner is decoration.
   */
  label?: string;
  className?: string;
}

export function Spinner({ label, className }: SpinnerProps) {
  const ring = (
    <span
      aria-hidden="true"
      className={cx(
        'inline-block size-5 animate-spin rounded-full border-2 border-border-strong border-t-fg motion-reduce:animate-none',
        className,
      )}
    />
  );
  if (label === undefined) {
    return ring;
  }
  return (
    <span role="status" className="inline-flex">
      {ring}
      <span className="sr-only">{label}</span>
    </span>
  );
}
