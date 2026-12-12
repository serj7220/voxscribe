import type { ComponentProps } from 'react';

import { cx } from './cx';

export type ButtonVariant = 'primary' | 'secondary' | 'danger' | 'ghost';
export type ButtonSize = 'sm' | 'md';

const variantClass: Record<ButtonVariant, string> = {
  primary: 'bg-accent text-on-accent hover:bg-accent-hover',
  secondary: 'border border-border-strong bg-surface text-fg hover:bg-subtle',
  danger: 'border border-danger-border bg-surface text-danger-fg hover:bg-danger-subtle',
  ghost: 'text-fg-muted hover:bg-subtle hover:text-fg',
};

const sizeClass: Record<ButtonSize, string> = {
  sm: 'px-3 py-1.5 text-sm',
  md: 'px-4 py-2 text-sm',
};

export interface ButtonStyle {
  variant?: ButtonVariant | undefined;
  size?: ButtonSize | undefined;
  className?: string | undefined;
}

/**
 * The button look as a class string — for a link that should look like a button (a router
 * `Link`, or a plain `<a>` that leaves the app) without nesting a button inside a link.
 */
export function buttonClass({ variant = 'secondary', size = 'md', className }: ButtonStyle = {}) {
  return cx(
    'inline-flex items-center justify-center gap-2 rounded-control font-medium transition-colors',
    'disabled:cursor-not-allowed disabled:opacity-50 motion-reduce:transition-none',
    variantClass[variant],
    sizeClass[size],
    className,
  );
}

export type ButtonProps = ComponentProps<'button'> & ButtonStyle;

/** `type="button"` unless told otherwise: a button inside a form never submits by accident. */
export function Button({ variant, size, className, type = 'button', ...props }: ButtonProps) {
  return <button type={type} className={buttonClass({ variant, size, className })} {...props} />;
}
