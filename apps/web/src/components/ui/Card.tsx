import type { HTMLAttributes } from 'react';

import { cx } from './cx';

export interface CardProps extends HTMLAttributes<HTMLElement> {
  /** The element that fits the content: `article` for a result, `section` for a titled part, `li` in a list of cards. */
  as?: 'div' | 'section' | 'article' | 'li';
}

/** A bordered surface on the page background. Padding comes with it; pass `className` to change. */
export function Card({ as: Element = 'div', className, ...props }: CardProps) {
  return (
    <Element
      className={cx('rounded-card border border-border bg-surface p-5', className)}
      {...props}
    />
  );
}
