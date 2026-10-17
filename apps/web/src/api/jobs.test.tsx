import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook } from '@testing-library/react';
import type { JobSnapshot, TranscribeResponse } from '@voxscribe/shared';
import type { PropsWithChildren } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { FakeEventSource, installNetworkFakes } from '../test/fakes';
import { applyJobEvent, jobQueryKey, useJobEvents } from './jobs';

const JOB_ID = '6f1c1f5e-3b1a-4c55-9a3e-0d6c2f9b7a11';

const pending: JobSnapshot = {
  id: JOB_ID,
  status: 'pending',
  stage: 'queued',
  createdAt: '2026-10-17T10:00:00.000Z',
  updatedAt: '2026-10-17T10:00:00.000Z',
};

const result: TranscribeResponse = {
  mode: 'transcript',
  sourceLang: 'auto',
  transcript: 'Hi.',
  models: { transcription: 'fake' },
  processingMs: 10,
};

describe('applyJobEvent', () => {
  it('replaces the state with a snapshot', () => {
    expect(applyJobEvent(undefined, { type: 'snapshot', job: pending })).toEqual(pending);
  });

  it('ignores a delta without a snapshot first', () => {
    expect(applyJobEvent(undefined, { type: 'stage', stage: 'transcribing' })).toBeUndefined();
  });

  it('moves through stages and clears the progress on the next stage', () => {
    let job = applyJobEvent(pending, { type: 'stage', stage: 'translating' });
    job = applyJobEvent(job, { type: 'progress', stage: 'translating', done: 2, total: 5 });
    expect(job).toMatchObject({
      status: 'running',
      stage: 'translating',
      progress: { done: 2, total: 5 },
    });

    job = applyJobEvent(job, { type: 'completed', result });
    expect(job).toMatchObject({ status: 'completed', stage: 'translating', result });
    expect(job).not.toHaveProperty('progress');
  });

  it('records a failure and a cancel with their errors', () => {
    expect(
      applyJobEvent(pending, { type: 'failed', error: { code: 'UPSTREAM_ERROR', message: 'x' } }),
    ).toMatchObject({ status: 'failed', error: { code: 'UPSTREAM_ERROR' } });
    expect(applyJobEvent(pending, { type: 'cancelled' })).toMatchObject({
      status: 'cancelled',
      stage: 'queued',
      error: { code: 'JOB_CANCELLED' },
    });
  });
});

describe('useJobEvents', () => {
  let queryClient: QueryClient;

  beforeEach(() => {
    installNetworkFakes();
    queryClient = new QueryClient();
  });

  const wrapper = ({ children }: PropsWithChildren) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const cached = () => queryClient.getQueryData<JobSnapshot>(jobQueryKey(JOB_ID));

  it('opens the job stream and writes every event into the cache', () => {
    renderHook(
      () => {
        useJobEvents(JOB_ID);
      },
      { wrapper },
    );
    const source = FakeEventSource.last();

    source.emit({ type: 'snapshot', job: pending });
    source.emit({ type: 'stage', stage: 'transcribing' });

    expect(source.url).toBe(`/api/jobs/${JOB_ID}/events`);
    expect(cached()).toMatchObject({ status: 'running', stage: 'transcribing' });
  });

  it('closes the stream after the final event', () => {
    renderHook(
      () => {
        useJobEvents(JOB_ID);
      },
      { wrapper },
    );
    const source = FakeEventSource.last();
    source.emit({ type: 'snapshot', job: pending });

    source.emit({ type: 'completed', result });

    expect(source.close).toHaveBeenCalledOnce();
    expect(cached()).toMatchObject({ status: 'completed', result });
  });

  it('ignores a message that does not match the contract', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    renderHook(
      () => {
        useJobEvents(JOB_ID);
      },
      { wrapper },
    );
    const source = FakeEventSource.last();
    source.emit({ type: 'snapshot', job: pending });

    source.emit('{"type":"stage","stage":"dancing"}');
    source.emit('not json');

    expect(cached()).toEqual(pending);
    expect(warn).toHaveBeenCalledTimes(2);
  });

  it('closes the stream on unmount', () => {
    const { unmount } = renderHook(
      () => {
        useJobEvents(JOB_ID);
      },
      { wrapper },
    );

    unmount();

    expect(FakeEventSource.last().close).toHaveBeenCalledOnce();
  });

  it('opens nothing without a job id', () => {
    renderHook(
      () => {
        useJobEvents(undefined);
      },
      { wrapper },
    );

    expect(FakeEventSource.instances).toHaveLength(0);
  });

  it('keeps exactly one open stream under StrictMode', () => {
    // StrictMode mounts, unmounts and mounts again in development: the first stream must close.
    renderHook(
      () => {
        useJobEvents(JOB_ID);
      },
      { wrapper, reactStrictMode: true },
    );

    const open = FakeEventSource.instances.filter(
      (source) => source.readyState !== FakeEventSource.CLOSED,
    );
    expect(FakeEventSource.instances).toHaveLength(2);
    expect(open).toHaveLength(1);
  });
});
