import type { JobSnapshot } from '@voxscribe/shared';

import { type PlainMessageKey, t } from '../../i18n/t';
import type { ClientPhase, RunInfo } from './useTranscribeJob';

export type StepId =
  | 'preparing'
  | 'browser-extract'
  | 'upload'
  | 'server-extract'
  | 'transcribing'
  | 'translating'
  | 'summarizing'
  | 'done';

export interface ProgressStep {
  id: StepId;
  label: string;
  state: 'done' | 'active' | 'pending';
  /** E.g. "42%" or "2/5" — only on the active step. */
  detail?: string;
}

const labels: Record<StepId, PlainMessageKey> = {
  preparing: 'progress.step.preparing',
  'browser-extract': 'progress.step.browserExtract',
  upload: 'progress.step.upload',
  'server-extract': 'progress.step.serverExtract',
  transcribing: 'progress.step.transcribing',
  translating: 'progress.step.translating',
  summarizing: 'progress.step.summarizing',
  done: 'progress.step.done',
};

const percent = (ratio: number) => `${Math.round(ratio * 100)}%`;

/**
 * Client and server stages as one list, in order. Steps this run skips are not shown at all
 * (no extraction for small audio, no LLM step for a transcript). `undefined` when there is
 * nothing to show — before the start, or after a failure or a cancel (a message says why).
 */
export function buildProgressSteps(
  client: ClientPhase,
  run: RunInfo | undefined,
  job: JobSnapshot | undefined,
): ProgressStep[] | undefined {
  if (
    !run ||
    client.phase === 'idle' ||
    client.phase === 'failed' ||
    client.phase === 'cancelled'
  ) {
    return undefined;
  }
  if (job && (job.status === 'failed' || job.status === 'cancelled')) {
    return undefined;
  }

  const ids: StepId[] = ['preparing'];
  if (run.extractInBrowser) {
    ids.push('browser-extract');
  }
  ids.push('upload');
  // Also when the server decides to extract on its own (audio without a stated duration).
  if (run.extractOnServer || job?.stage === 'extracting') {
    ids.push('server-extract');
  }
  ids.push('transcribing');
  if (run.mode === 'translation') {
    ids.push('translating');
  } else if (run.mode === 'summary') {
    ids.push('summarizing');
  }
  ids.push('done');

  const { current, detail } = currentStep(client, job, ids);
  const currentIndex = ids.indexOf(current);
  return ids.map((id, index) => {
    const state = id === 'done' && current === 'done' ? 'done' : stateOf(index, currentIndex);
    return {
      id,
      label: t(labels[id]),
      state,
      ...(state === 'active' && detail !== undefined && { detail }),
    };
  });
}

/**
 * What a screen reader should hear: the step that runs now (or "Done"). The list itself is not
 * a live region — percentages change many times a second and would flood the announcements.
 */
export function describeActiveStep(steps: ProgressStep[]): string | undefined {
  return (steps.find((step) => step.state === 'active') ?? steps.at(-1))?.label;
}

function stateOf(index: number, currentIndex: number): ProgressStep['state'] {
  if (index < currentIndex) {
    return 'done';
  }
  return index === currentIndex ? 'active' : 'pending';
}

function currentStep(
  client: ClientPhase,
  job: JobSnapshot | undefined,
  ids: StepId[],
): { current: StepId; detail?: string } {
  switch (client.phase) {
    case 'preparing': {
      return { current: 'preparing' };
    }
    case 'extracting': {
      return { current: 'browser-extract', detail: percent(client.ratio) };
    }
    case 'uploading': {
      return { current: 'upload', detail: percent(client.ratio) };
    }
    default: {
      break;
    }
  }

  // The job exists. Until its first stage it waits (in the queue, or for ffprobe).
  const firstServerStep = ids[ids.indexOf('upload') + 1] ?? 'transcribing';
  if (!job || job.status === 'pending') {
    return { current: firstServerStep, detail: t('progress.waiting') };
  }
  if (job.status === 'completed') {
    return { current: 'done' };
  }
  switch (job.stage) {
    case 'extracting': {
      return { current: 'server-extract' };
    }
    case 'translating': {
      return withSteps('translating', job.progress);
    }
    case 'summarizing': {
      return { current: 'summarizing' };
    }
    default: {
      // Segments of a long recording; a single file reports no progress.
      return withSteps('transcribing', job.progress);
    }
  }
}

function withSteps(
  current: StepId,
  progress: JobSnapshot['progress'],
): { current: StepId; detail?: string } {
  return progress ? { current, detail: `${progress.done}/${progress.total}` } : { current };
}
