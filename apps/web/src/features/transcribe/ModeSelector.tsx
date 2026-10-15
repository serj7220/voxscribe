import type { OutputMode } from '@voxscribe/shared';
import { useId } from 'react';
import type { UseFormRegisterReturn } from 'react-hook-form';

const MODES: readonly { value: OutputMode; label: string; description: string }[] = [
  { value: 'transcript', label: 'Transcript', description: 'The text in the spoken language' },
  { value: 'translation', label: 'Translation', description: 'The full text in another language' },
  { value: 'summary', label: 'Summary', description: 'Key points in the language you choose' },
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
      <legend className="mb-1 text-sm font-medium text-slate-700">What do you need?</legend>
      <div className="grid gap-2 sm:grid-cols-3">
        {MODES.map(({ value, label, description }) => {
          const id = `${idPrefix}-${value}`;
          return (
            <label
              key={value}
              htmlFor={id}
              className="flex cursor-pointer gap-2 rounded-lg border border-slate-300 bg-white p-3 has-checked:border-slate-900 has-checked:ring-1 has-checked:ring-slate-900"
            >
              <input id={id} type="radio" value={value} className="mt-1" {...registration} />
              <span className="flex flex-col">
                <span className="text-sm font-medium">{label}</span>
                <span className="text-xs text-slate-500">{description}</span>
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
