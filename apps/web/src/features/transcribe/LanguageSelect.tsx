import { type Language, SUPPORTED_LANGUAGES } from '@voxscribe/shared';
import { type ComponentProps, useId } from 'react';

/** "Deutsch — German"; just "English" where both names are the same. */
function optionLabel({ name, nativeName }: Language): string {
  return name === nativeName ? name : `${nativeName} — ${name}`;
}

export interface LanguageSelectProps extends Omit<ComponentProps<'select'>, 'id' | 'children'> {
  label: string;
  /** Adds the "detect automatically" option (source language only). */
  includeAuto?: boolean;
  error?: string | undefined;
}

/** A labelled `<select>` of the supported languages. Spread `register(...)` into it. */
export function LanguageSelect({
  label,
  includeAuto = false,
  error,
  ...selectProps
}: LanguageSelectProps) {
  const id = useId();
  const errorId = useId();

  return (
    <div className="flex flex-1 flex-col gap-1">
      <label htmlFor={id} className="text-sm font-medium text-slate-700">
        {label}
      </label>
      <select
        id={id}
        aria-invalid={error !== undefined}
        aria-describedby={error ? errorId : undefined}
        className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-800 aria-invalid:border-red-400"
        {...selectProps}
      >
        {includeAuto && <option value="auto">Detect automatically</option>}
        {SUPPORTED_LANGUAGES.map((language) => (
          <option key={language.code} value={language.code}>
            {optionLabel(language)}
          </option>
        ))}
      </select>
      {error && (
        <p id={errorId} role="alert" className="text-sm text-red-600">
          {error}
        </p>
      )}
    </div>
  );
}
