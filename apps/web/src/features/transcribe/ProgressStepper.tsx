import type { ProgressStep } from './progress-steps';

export interface ProgressStepperProps {
  steps: ProgressStep[];
}

const stateText: Record<ProgressStep['state'], string> = {
  done: '(done)',
  active: '(in progress)',
  pending: '(not started)',
};

function StepIcon({ state }: { state: ProgressStep['state'] }) {
  if (state === 'done') {
    return (
      <span
        aria-hidden="true"
        className="flex size-5 items-center justify-center rounded-full bg-emerald-600 text-xs text-white"
      >
        ✓
      </span>
    );
  }
  if (state === 'active') {
    return (
      <span
        aria-hidden="true"
        className="size-5 animate-spin rounded-full border-2 border-slate-300 border-t-slate-800"
      />
    );
  }
  return <span aria-hidden="true" className="size-5 rounded-full border-2 border-slate-200" />;
}

/** The steps of the current run; the page announces the active one in its live region. */
export function ProgressStepper({ steps }: ProgressStepperProps) {
  return (
    <div className="rounded-lg border border-slate-200 bg-white px-4 py-3">
      <ol className="flex flex-col gap-2 text-sm">
        {steps.map((step) => (
          <li
            key={step.id}
            aria-current={step.state === 'active' ? 'step' : undefined}
            className={`flex items-center gap-3 ${step.state === 'pending' ? 'text-slate-400' : 'text-slate-800'}`}
          >
            <StepIcon state={step.state} />
            <span className={step.state === 'active' ? 'font-medium' : undefined}>
              {step.label}
            </span>
            {step.detail !== undefined && (
              <span className="text-slate-500 tabular-nums">{step.detail}</span>
            )}
            {/* The icons are decorative; the state is spelled out for screen readers. */}
            <span className="sr-only">{stateText[step.state]}</span>
          </li>
        ))}
      </ol>
    </div>
  );
}
