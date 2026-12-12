import type { HTMLAttributes, ReactNode } from 'react';

import { cx } from './cx';

export type AlertTone = 'error' | 'warning' | 'success' | 'info';

const toneClass: Record<AlertTone, string> = {
  error: 'border-danger-border bg-danger-subtle text-danger-fg',
  warning: 'border-warning-border bg-warning-subtle text-warning-fg',
  success: 'border-success-border bg-success-subtle text-success-fg',
  info: 'border-border bg-subtle text-fg',
};

export interface AlertProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  tone: AlertTone;
  title?: ReactNode;
}

/**
 * A message box. No `role` of its own: pass `role="alert"` for a message that appears after an
 * action, or put it inside an existing live region — announcing it twice would be noise.
 */
export function Alert({ tone, title, className, children, ...props }: AlertProps) {
  return (
    <div
      className={cx('rounded-control border px-4 py-3 text-sm', toneClass[tone], className)}
      {...props}
    >
      {title !== undefined && <p className="font-semibold">{title}</p>}
      {children}
    </div>
  );
}
