import { type ComponentType, useEffect, useState } from 'react';

import { Button } from '../../components/ui/Button';
import { Card } from '../../components/ui/Card';
import { cx } from '../../components/ui/cx';
import {
  CheckIcon,
  ClockIcon,
  HourglassIcon,
  type IconProps,
  ListIcon,
  ServerIcon,
  TextIcon,
  TranslateIcon,
  UploadIcon,
  WaveformIcon,
} from '../../components/ui/icons';
import { type PlainMessageKey, t } from '../../i18n/t';
import { formatDuration } from '../../lib/format';
import type { ProgressStep, StepId } from './progress-steps';

export interface ProgressStepperProps {
  steps: ProgressStep[];
  /** `Date.now()` when the run started. */
  startedAt: number;
  /** While true the clock ticks and Cancel is offered; after that the time stays put. */
  running: boolean;
  onCancel: () => void;
}

const stateText: Record<ProgressStep['state'], PlainMessageKey> = {
  done: 'progress.state.done',
  active: 'progress.state.active',
  pending: 'progress.state.pending',
};

const stepIcons: Record<StepId, ComponentType<IconProps>> = {
  preparing: HourglassIcon,
  'browser-extract': WaveformIcon,
  upload: UploadIcon,
  'server-extract': ServerIcon,
  transcribing: TextIcon,
  translating: TranslateIcon,
  summarizing: ListIcon,
  done: CheckIcon,
};

function StepIcon({ step }: { step: ProgressStep }) {
  const StageIcon = step.state === 'done' ? CheckIcon : stepIcons[step.id];
  return (
    <span
      aria-hidden="true"
      className={cx(
        'relative z-10 flex size-9 shrink-0 items-center justify-center rounded-full border-2',
        step.state === 'done' && 'border-success bg-success text-surface',
        step.state === 'active' && 'border-accent-subtle bg-surface text-accent-fg',
        step.state === 'pending' && 'border-border bg-surface text-fg-subtle',
      )}
    >
      <StageIcon className="size-4" />
      {/* A turning arc around the active stage; a still ring when the user prefers less motion. */}
      {step.state === 'active' && (
        <span className="absolute -inset-0.5 animate-spin rounded-full border-2 border-transparent border-t-accent motion-reduce:animate-none motion-reduce:border-accent" />
      )}
    </span>
  );
}

/** Seconds since `startedAt`, ticking while `running`; it keeps the last value afterwards. */
function useElapsedSec(startedAt: number, running: boolean): number {
  const [now, setNow] = useState(startedAt);
  useEffect(() => {
    if (!running) {
      return;
    }
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => {
      clearInterval(timer);
    };
  }, [running]);
  return Math.max(0, (now - startedAt) / 1000);
}

/**
 * The steps of the current run: a row of stages from the `sm` breakpoint, a list on a phone.
 * The page announces the active step in its live region — the list itself is not live.
 */
export function ProgressStepper({ steps, startedAt, running, onCancel }: ProgressStepperProps) {
  const elapsed = formatDuration(useElapsedSec(startedAt, running));

  return (
    <Card className="flex flex-col gap-4 px-4 py-4">
      <ol
        aria-label={t('progress.label')}
        className="flex flex-col gap-3 text-sm sm:flex-row sm:gap-0"
      >
        {steps.map((step, index) => (
          <li
            key={step.id}
            aria-current={step.state === 'active' ? 'step' : undefined}
            className={cx(
              'relative flex items-center gap-3 sm:flex-1 sm:flex-col sm:gap-1.5 sm:text-center',
              step.state === 'pending' ? 'text-fg-subtle' : 'text-fg',
            )}
          >
            {/* The line from the previous stage to this one, behind the icons (row layout only). */}
            {index > 0 && (
              <span
                aria-hidden="true"
                className={cx(
                  'absolute top-[1.0625rem] right-1/2 hidden h-0.5 w-full sm:block',
                  step.state === 'pending' ? 'bg-border' : 'bg-success',
                )}
              />
            )}
            <StepIcon step={step} />
            <span className={step.state === 'active' ? 'font-medium' : undefined}>
              {step.label}
            </span>
            {step.detail !== undefined && (
              <span className="text-fg-subtle tabular-nums">{step.detail}</span>
            )}
            {/* The icons are decorative; the state is spelled out for screen readers. */}
            <span className="sr-only">{t(stateText[step.state])}</span>
          </li>
        ))}
      </ol>

      <div className="flex items-center justify-between gap-3 border-t border-border pt-3">
        <p className="flex items-center gap-2 text-sm text-fg-muted tabular-nums">
          <ClockIcon className="size-4" />
          {running
            ? t('progress.elapsed', { time: elapsed })
            : t('progress.finishedIn', { time: elapsed })}
        </p>
        {running && (
          <Button size="sm" variant="secondary" onClick={onCancel}>
            {t('progress.cancel')}
          </Button>
        )}
      </div>
    </Card>
  );
}
