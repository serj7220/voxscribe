import { en, type MessageKey, type Messages } from './messages';

/** `'Hi {name}, {count} new'` → `'name' | 'count'`. */
export type ParamNames<Text extends string> = Text extends `${string}{${infer Name}}${infer Rest}`
  ? Name | ParamNames<Rest>
  : never;

/**
 * A key whose message takes no parameters — the type for keys kept in tables (labels per mode,
 * per step), which `t()` then looks up without arguments.
 */
export type PlainMessageKey = {
  [Key in MessageKey]: ParamNames<Messages[Key]> extends never ? Key : never;
}[MessageKey];

type ParamsOf<Key extends MessageKey> = Record<ParamNames<Messages[Key]>, string | number>;

/** A message without parameters takes none; one with parameters needs all of them. */
type ParamsArg<Key extends MessageKey> =
  ParamNames<Messages[Key]> extends never ? [] : [params: ParamsOf<Key>];

/**
 * Looks up a UI string: `t('nav.admin')`, `t('apiStatus.error', { message })`. A typed helper
 * instead of `react-i18next`: one language for now, no runtime to ship, and the compiler catches
 * an unknown key or a missing parameter. Swapping in a library later keeps the call sites.
 */
export function t<Key extends MessageKey>(key: Key, ...[params]: ParamsArg<Key>): string {
  const text: string = en[key];
  if (!params) {
    return text;
  }
  const values: Record<string, string | number> = params;
  return text.replace(/\{(\w+)\}/g, (placeholder, name: string) =>
    name in values ? String(values[name]) : placeholder,
  );
}
