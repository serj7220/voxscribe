import type { OutputMode } from '@voxscribe/shared';
import { useId } from 'react';
import type { UseFormRegisterReturn } from 'react-hook-form';

import { labelClass } from '../../components/ui/field';
import { type PlainMessageKey, t } from '../../i18n/t';

/** Catalogue keys, not texts: looked up at render, so a later locale switch is picked up. */
const MODES: readonly {
  value: OutputMode;
  label: PlainMessageKey;
  description: PlainMessageKey;
}[] = [
  { value: 'transcript', label: 'mode.transcript', description: 'mode.transcript.description' },
  { value: 'translation', label: 'mode.translation', description: 'mode.translation.description' },
  { value: 'summary', label: 'mode.summary', description: 'mode.summary.description' },
];

export interface ModeSelectorProps {
  /** `register('mode')` — every radio shares the same registration. */
  registration: UseFormRegisterReturn<'mode'>;
}

/** A radio group in a fieldset: the legend names the group for screen readers. */
export function ModeSelector({ registration }: ModeSelectorProps) {
  const idPrefix = useId();

  return (
    <fieldset className="flex flex-col gap-2">
      <legend className={`mb-1 ${labelClass}`}>{t('mode.legend')}</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {MODES.map(({ value, label, description }) => {
          const id = `${idPrefix}-${value}`;
          return (
            <label
              key={value}
              htmlFor={id}
              className="flex cursor-pointer gap-2 rounded-control border border-border-strong bg-surface p-3 hover:bg-subtle has-checked:border-accent has-checked:ring-1 has-checked:ring-accent"
            >
              <input id={id} type="radio" value={value} className="mt-1" {...registration} />
              <span className="flex flex-col">
                <span className="text-sm font-medium">{t(label)}</span>
                <span className="text-xs text-fg-subtle">{t(description)}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
