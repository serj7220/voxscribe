import { Fragment, type ReactNode } from 'react';

import { en, type MessageKey, type Messages } from './messages';
import type { ParamNames } from './t';

/**
 * `t()` for a sentence with elements inside — a link, a `<strong>`: `{name}` is replaced by the
 * node given for it, so the whole sentence stays one catalogue entry (a translation may move the
 * link) instead of being cut into pieces around it. Plain strings and numbers work too.
 */
export function tRich<Key extends MessageKey>(
  key: Key,
  params: Record<ParamNames<Messages[Key]>, ReactNode>,
): ReactNode {
  const values: Record<string, ReactNode> = params;
  // A capturing group keeps the names: even indexes are text, odd ones parameter names.
  return en[key]
    .split(/\{(\w+)\}/g)
    .map((part, index) => (
      <Fragment key={index}>{index % 2 === 0 ? part : (values[part] ?? `{${part}}`)}</Fragment>
    ));
}
