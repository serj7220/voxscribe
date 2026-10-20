import type { JobSnapshot } from '@voxscribe/shared';
import { describe, expect, it } from 'vitest';

import { buildProgressSteps, describeActiveStep, type ProgressStep } from './progress-steps';
import type { RunInfo } from './useTranscribeJob';

const transcriptRun: RunInfo = {
  mode: 'transcript',
  extractInBrowser: false,
  extractOnServer: false,
};
const videoTranslation: RunInfo = {
  mode: 'translation',
  extractInBrowser: true,
  extractOnServer: false,
};

const base = {
  id: '6f1c1f5e-3b1a-4c55-9a3e-0d6c2f9b7a11',
  createdAt: '2026-10-17T10:00:00.000Z',
  updatedAt: '2026-10-17T10:00:00.000Z',
};
const jobPhase = { phase: 'job', jobId: base.id } as const;

/** "label:state[:detail]" per step — compact and readable in a failing diff. */
const summary = (steps: ProgressStep[] | undefined) =>
  steps?.map(({ label, state, detail }) =>
    [label, state, ...(detail === undefined ? [] : [detail])].join(':'),
  );

describe('buildProgressSteps', () => {
  it('shows only the steps of a small-audio transcript', () => {
    expect(summary(buildProgressSteps({ phase: 'preparing' }, transcriptRun, undefined))).toEqual([
      'Preparing:active',
      'Uploading:pending',
      'Transcribing:pending',
      'Done:pending',
    ]);
  });

  it('shows browser extraction with its percentage', () => {
    expect(
      summary(
        buildProgressSteps({ phase: 'extracting', ratio: 0.426 }, videoTranslation, undefined),
      ),
    ).toEqual([
      'Preparing:done',
      'Extracting audio:active:43%',
      'Uploading:pending',
      'Transcribing:pending',
      'Translating:pending',
      'Done:pending',
    ]);
  });

  it('shows the upload percentage', () => {
    const steps = buildProgressSteps({ phase: 'uploading', ratio: 0.5 }, transcriptRun, undefined);

    expect(steps?.find((step) => step.state === 'active')).toMatchObject({
      label: 'Uploading',
      detail: '50%',
    });
  });

  it('marks the first server step as waiting while the job is queued', () => {
    const job: JobSnapshot = { ...base, status: 'pending', stage: 'queued' };

    expect(summary(buildProgressSteps(jobPhase, transcriptRun, job))).toContain(
      'Transcribing:active:waiting in queue',
    );
  });

  it('shows translated chunks as n/m', () => {
    const job: JobSnapshot = {
      ...base,
      status: 'running',
      stage: 'translating',
      progress: { done: 2, total: 5 },
    };

    expect(summary(buildProgressSteps(jobPhase, videoTranslation, job))).toEqual([
      'Preparing:done',
      'Extracting audio:done',
      'Uploading:done',
      'Transcribing:done',
      'Translating:active:2/5',
      'Done:pending',
    ]);
  });

  it('shows transcribed segments of a long recording as n/m', () => {
    const job: JobSnapshot = {
      ...base,
      status: 'running',
      stage: 'transcribing',
      progress: { done: 1, total: 3 },
    };

    expect(summary(buildProgressSteps(jobPhase, videoTranslation, job))).toContain(
      'Transcribing:active:1/3',
    );
  });

  it('adds server extraction for the fallback path and when the server extracts on its own', () => {
    const extracting: JobSnapshot = { ...base, status: 'running', stage: 'extracting' };
    const fallbackRun: RunInfo = {
      mode: 'summary',
      extractInBrowser: false,
      extractOnServer: true,
    };

    expect(summary(buildProgressSteps(jobPhase, fallbackRun, extracting))).toEqual([
      'Preparing:done',
      'Uploading:done',
      'Extracting audio on the server:active',
      'Transcribing:pending',
      'Summarizing:pending',
      'Done:pending',
    ]);
    expect(summary(buildProgressSteps(jobPhase, transcriptRun, extracting))).toContain(
      'Extracting audio on the server:active',
    );
  });

  it('marks everything done when the job completed', () => {
    const job: JobSnapshot = {
      ...base,
      status: 'completed',
      stage: 'transcribing',
      result: {
        mode: 'transcript',
        sourceLang: 'auto',
        transcript: 'Hi.',
        models: { transcription: 'fake' },
        processingMs: 1,
      },
    };
    const steps = buildProgressSteps(jobPhase, transcriptRun, job);

    expect(steps?.every((step) => step.state === 'done')).toBe(true);
    expect(steps && describeActiveStep(steps)).toBe('Done');
  });

  it.each([
    ['idle', { phase: 'idle' } as const, undefined],
    ['a browser-side failure', { phase: 'failed', error: new Error('x') } as const, undefined],
    ['a cancel before the upload', { phase: 'cancelled' } as const, undefined],
    [
      'a failed job',
      jobPhase,
      {
        ...base,
        status: 'failed',
        stage: 'transcribing',
        error: { code: 'UPSTREAM_ERROR', message: 'x' },
      } satisfies JobSnapshot,
    ],
  ])('shows nothing for %s', (_, client, job) => {
    expect(buildProgressSteps(client, transcriptRun, job)).toBeUndefined();
  });
});
