import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CreateJobResponseSchema,
  type JobEvent,
  JobEventSchema,
  type JobSnapshot,
  JobSnapshotSchema,
  SummaryResponseSchema,
  type TranscribeOptions,
  type UploadExtraction,
} from '@voxscribe/shared';
import { useEffect, useRef } from 'react';
import { z } from 'zod';

import { meQueryKey } from './auth';
import { apiFetch } from './client';
import { type UploadProgress, uploadWithProgress } from './upload';

export const jobQueryKey = (jobId: string) => ['job', jobId] as const;

export function isTerminalJob(job: JobSnapshot): boolean {
  return job.status === 'completed' || job.status === 'failed' || job.status === 'cancelled';
}

/**
 * Applies one SSE event to the cached snapshot. The `snapshot` event replaces everything (it
 * starts every stream, also after a reconnect); the others are deltas on top of it, so a delta
 * that arrives without a snapshot first has nothing to apply to and is dropped.
 * `updatedAt` is left as is: only the server knows it, and the UI doesn't show it.
 */
export function applyJobEvent(
  job: JobSnapshot | undefined,
  event: JobEvent,
): JobSnapshot | undefined {
  if (event.type === 'snapshot') {
    return event.job;
  }
  if (!job) {
    return undefined;
  }
  // Progress belongs to one stage: a new stage or the end clears it.
  const { progress: _progress, ...withoutProgress } = job;
  switch (event.type) {
    case 'stage': {
      return { ...withoutProgress, status: 'running', stage: event.stage };
    }
    case 'progress': {
      return { ...job, progress: { done: event.done, total: event.total } };
    }
    case 'completed': {
      return { ...withoutProgress, status: 'completed', result: event.result };
    }
    case 'failed': {
      return { ...withoutProgress, status: 'failed', error: event.error };
    }
    case 'cancelled': {
      return {
        ...withoutProgress,
        status: 'cancelled',
        error: { code: 'JOB_CANCELLED', message: 'The job was cancelled.' },
      };
    }
  }
}

export interface CreateJobRequest extends TranscribeOptions {
  file: File;
}

export interface CreateJobVariables {
  request: CreateJobRequest;
  /** Whether the file is audio this browser extracted — for the server's statistics only. */
  extraction?: UploadExtraction;
  onProgress?: (progress: UploadProgress) => void;
  signal?: AbortSignal;
}

/** Uploads the file with the options as multipart fields; the API answers 202 with the job id. */
export async function createJob({
  request,
  extraction = 'none',
  onProgress,
  signal,
}: CreateJobVariables) {
  const { file, sourceLang, mode, targetLang } = request;
  const body = new FormData();
  body.append('file', file);
  body.append('sourceLang', sourceLang);
  body.append('mode', mode);
  // Absent in transcript mode: the shared schema strips it.
  if (targetLang !== undefined) {
    body.append('targetLang', targetLang);
  }
  body.append('extraction', extraction);
  const { jobId } = await uploadWithProgress({
    path: '/jobs',
    body,
    schema: CreateJobResponseSchema,
    ...(onProgress && { onProgress }),
    ...(signal && { signal }),
  });
  return jobId;
}

/** A mutation, not a query: each call uploads a file and costs money, so it never runs on its own. */
export function useCreateJobMutation() {
  return useMutation({ mutationFn: createJob });
}

/**
 * The job's snapshot from the Query cache — the one source of truth that `useJobEvents` keeps
 * up to date. The query doesn't fetch by itself (the SSE stream starts with a snapshot, and a
 * parallel GET could land after newer events and roll the state back); `useJobEvents` refetches
 * it only when the stream can't be opened at all, e.g. for a job that has expired.
 */
export function useJobQuery(jobId: string | undefined) {
  return useQuery({
    queryKey: jobQueryKey(jobId ?? ''),
    queryFn: () => apiFetch(`/jobs/${jobId ?? ''}`, JobSnapshotSchema),
    enabled: false,
    staleTime: Infinity,
    retry: false,
  });
}

/**
 * Subscribes to `/api/jobs/:id/events` and writes every event into the Query cache.
 *
 * Every message is parsed with `JobEventSchema` — the server validates what it sends, the client
 * validates what it gets. The `EventSource` is closed after a terminal event (otherwise it would
 * reconnect to the ended stream) and in the effect's cleanup. Under StrictMode the effect runs
 * twice in development: the first stream is opened and closed at once, the second one gets a
 * fresh `snapshot` — because every stream starts with one, a duplicate connection can't leave
 * the cache in a wrong state.
 */
export function useJobEvents(jobId: string | undefined): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (jobId === undefined) {
      return;
    }
    const key = jobQueryKey(jobId);
    const source = new EventSource(`/api/jobs/${jobId}/events`);

    source.addEventListener('message', (message: MessageEvent<string>) => {
      const parsed = JobEventSchema.safeParse(parseJson(message.data));
      if (!parsed.success) {
        console.warn('Ignoring a job event that does not match the contract', parsed.error);
        return;
      }
      const event = parsed.data;
      queryClient.setQueryData<JobSnapshot>(key, (job) => applyJobEvent(job, event));
      if (event.type === 'completed' || event.type === 'failed' || event.type === 'cancelled') {
        source.close();
        // The job's minutes are now charged (or refunded): the header shows the new quota.
        void queryClient.invalidateQueries({ queryKey: meQueryKey });
      }
    });
    source.addEventListener('error', () => {
      // A dropped connection is retried by EventSource itself (and the new stream starts with
      // a snapshot). CLOSED means the server refused the stream (e.g. 404 for an expired job):
      // ask for the snapshot once, so the UI gets the actual error.
      if (source.readyState === EventSource.CLOSED) {
        void queryClient.refetchQueries({ queryKey: key });
      }
    });

    return () => {
      source.close();
    };
  }, [jobId, queryClient]);
}

/** `DELETE /api/jobs/:id` answers 204 with no body; the `cancelled` event follows on the stream. */
export function useCancelJobMutation() {
  return useMutation({
    mutationFn: (jobId: string) => apiFetch(`/jobs/${jobId}`, z.undefined(), { method: 'DELETE' }),
  });
}

/**
 * `POST /api/jobs/:id/summary` — no body: the server summarizes the transcript it keeps in the
 * job. A repeated request costs nothing (the server keeps the summary), so a retry is safe.
 *
 * The request is aborted when the component unmounts — a new result replaces the old one, and
 * nobody would read its summary. (A mutation has no `signal` of its own, unlike a query.)
 */
export function useSummaryMutation(jobId: string) {
  const controllerRef = useRef<AbortController>(undefined);

  useEffect(() => {
    return () => {
      controllerRef.current?.abort();
    };
  }, []);

  return useMutation({
    mutationFn: () => {
      controllerRef.current?.abort();
      const controller = new AbortController();
      controllerRef.current = controller;
      return apiFetch(`/jobs/${jobId}/summary`, SummaryResponseSchema, {
        method: 'POST',
        signal: controller.signal,
      });
    },
  });
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
