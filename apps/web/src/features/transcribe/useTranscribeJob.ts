import type { JobSnapshot, OutputMode, Quota } from '@voxscribe/shared';
import { useCallback, useEffect, useRef, useState } from 'react';

import {
  type CreateJobRequest,
  isTerminalJob,
  useCancelJobMutation,
  useCreateJobMutation,
  useJobEvents,
  useJobQuery,
} from '../../api/jobs';
import { planUpload, supportsBrowserExtraction } from '../media/plan-upload';
import { prepareUpload } from '../media/prepare-upload';
import { assertQuotaCovers } from './quota-check';

/**
 * What happens in the browser before the job exists. After the upload the server's job is the
 * source of truth (in the Query cache), so `job` holds only its id.
 */
export type ClientPhase =
  | { phase: 'idle' }
  | { phase: 'preparing' }
  | { phase: 'extracting'; ratio: number }
  | { phase: 'uploading'; ratio: number }
  | { phase: 'job'; jobId: string }
  | { phase: 'failed'; error: unknown }
  | { phase: 'cancelled' };

/** Fixed at the start of a run, so the stepper knows which steps to show. */
export interface RunInfo {
  mode: OutputMode;
  extractInBrowser: boolean;
  /** The original goes up and the server extracts the audio (also after a browser failure). */
  extractOnServer: boolean;
}

export interface TranscribeJob {
  client: ClientPhase;
  run: RunInfo | undefined;
  job: JobSnapshot | undefined;
  /** An error loading the job's snapshot (e.g. it expired before the stream opened). */
  jobError: unknown;
  /** True from the click until the job has finished. */
  isActive: boolean;
  /** `Date.now()` when the current run started, for the elapsed time. */
  startedAt: number | undefined;
  start: (request: CreateJobRequest) => void;
  /** Starts the last request again — after a failure that may pass on a second try. */
  retry: () => void;
  /** Stops whatever runs now: browser extraction, the upload, or the server job. */
  cancel: () => void;
  reset: () => void;
}

/**
 * One transcription from start to finish: browser extraction → upload with progress → server job
 * with live events. Local state for the browser part (it never leaves this component), the
 * Query cache for the server part.
 */
export interface TranscribeJobOptions {
  canExtractInBrowser?: boolean;
  /** The server's duration limit (`GET /api/config`), for the browser extraction. */
  maxDurationSec?: number | undefined;
  /** Today's minutes (`/api/me`): a recording they can't cover is refused before any work. */
  quota?: Quota | undefined;
}

export function useTranscribeJob({
  canExtractInBrowser = supportsBrowserExtraction(),
  maxDurationSec,
  quota,
}: TranscribeJobOptions = {}): TranscribeJob {
  const [client, setClient] = useState<ClientPhase>({ phase: 'idle' });
  const [run, setRun] = useState<RunInfo>();
  const [startedAt, setStartedAt] = useState<number>();
  const controllerRef = useRef<AbortController | undefined>(undefined);
  const lastRequestRef = useRef<CreateJobRequest | undefined>(undefined);

  const { mutateAsync: createJob } = useCreateJobMutation();
  const { mutate: cancelJob } = useCancelJobMutation();
  const jobId = client.phase === 'job' ? client.jobId : undefined;
  useJobEvents(jobId);
  const jobQuery = useJobQuery(jobId);
  const job = jobId === undefined ? undefined : jobQuery.data;

  // Leaving the page stops the browser-side work (extraction, upload).
  useEffect(
    () => () => {
      controllerRef.current?.abort();
    },
    [],
  );

  const start = useCallback(
    (request: CreateJobRequest) => {
      const controller = new AbortController();
      controllerRef.current = controller;
      lastRequestRef.current = request;
      const { signal } = controller;
      // A run that was reset (another file chosen) must not touch the state any more.
      const update = (next: ClientPhase) => {
        if (controllerRef.current === controller) {
          setClient(next);
        }
      };
      const plan = planUpload(request.file, { canExtractInBrowser });
      setRun({
        mode: request.mode,
        extractInBrowser: plan.kind === 'extract',
        extractOnServer: plan.kind === 'upload-original',
      });
      setClient({ phase: 'preparing' });
      setStartedAt(Date.now());

      void (async () => {
        try {
          await assertQuotaCovers(request.file, quota);
          // Reading the length takes a moment; a cancel in between stops here.
          signal.throwIfAborted();
          const prepared = await prepareUpload(request.file, {
            canExtractInBrowser,
            signal,
            ...(maxDurationSec !== undefined && { maxDurationSec }),
            onExtractProgress: (ratio) => {
              update({ phase: 'extracting', ratio });
            },
          });
          if (
            plan.kind === 'extract' &&
            !prepared.extractedInBrowser &&
            controllerRef.current === controller
          ) {
            // Browser extraction failed and the original goes up: the server extracts instead.
            setRun(
              (current) =>
                current && { ...current, extractInBrowser: false, extractOnServer: true },
            );
          }
          update({ phase: 'uploading', ratio: 0 });
          const newJobId = await createJob({
            request: { ...request, file: prepared.file },
            extraction: prepared.extractedInBrowser ? 'browser' : 'none',
            signal,
            onProgress: ({ loaded, total }) => {
              update({ phase: 'uploading', ratio: total === 0 ? 0 : loaded / total });
            },
          });
          update({ phase: 'job', jobId: newJobId });
        } catch (error) {
          update(signal.aborted ? { phase: 'cancelled' } : { phase: 'failed', error });
        }
      })();
    },
    [canExtractInBrowser, createJob, maxDurationSec, quota],
  );

  const cancel = useCallback(() => {
    if (jobId === undefined) {
      controllerRef.current?.abort();
    } else {
      cancelJob(jobId);
    }
  }, [cancelJob, jobId]);

  const retry = useCallback(() => {
    if (lastRequestRef.current) {
      start(lastRequestRef.current);
    }
  }, [start]);

  const reset = useCallback(() => {
    controllerRef.current?.abort();
    controllerRef.current = undefined;
    lastRequestRef.current = undefined;
    setClient({ phase: 'idle' });
    setRun(undefined);
    setStartedAt(undefined);
  }, []);

  const isActive =
    client.phase === 'preparing' ||
    client.phase === 'extracting' ||
    client.phase === 'uploading' ||
    (client.phase === 'job' && !jobQuery.isError && (job === undefined || !isTerminalJob(job)));

  return {
    client,
    run,
    job,
    jobError: jobQuery.error,
    isActive,
    startedAt,
    start,
    retry,
    cancel,
    reset,
  };
}
