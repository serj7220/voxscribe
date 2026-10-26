import { getSummarySource, type SourceLanguage, type SummaryResponse } from '@voxscribe/shared';

import { HttpError } from '../lib/http-error';
import type { LlmProvider } from '../providers/llm';
import { summarizeText } from '../services/summarize';
import { detectLanguage } from '../text/detect-language';
import { jobNotFoundError, type JobStore } from './job-store';

export interface SummaryOutcome {
  response: SummaryResponse;
  /**
   * Where the summary came from — for the log line: `llm` — this request made the call;
   * `in-flight` — it waited for a call another request had started; `store` — kept from earlier.
   */
  from: 'llm' | 'in-flight' | 'store';
  /** Only when this request made the call. */
  stats?: { promptVersion: string; llmCalls: number };
}

export interface JobSummarizer {
  /** `signal` — the client went away; the call is aborted only if nobody else waits for it. */
  summarize(jobId: string, signal: AbortSignal): Promise<SummaryOutcome>;
}

export interface JobSummarizerDeps {
  store: JobStore;
  llmProvider: LlmProvider;
  maxOutputTokens: number;
}

interface CallResult {
  response: SummaryResponse;
  stats: { promptVersion: string; llmCalls: number };
}

/** One LLM call for one job, shared by every request that asks while it runs. */
interface Flight {
  promise: Promise<CallResult>;
  controller: AbortController;
  waiters: number;
}

/**
 * Summaries of finished jobs: always of the transcript the server keeps in the job's result —
 * there is no way to send text of your own (that would make the endpoint a free LLM proxy).
 * One paid call per job at most: a summary is kept in the job, and requests that arrive while
 * the call runs wait for the same call instead of starting another.
 */
export function createJobSummarizer({
  store,
  llmProvider,
  maxOutputTokens,
}: JobSummarizerDeps): JobSummarizer {
  const flights = new Map<string, Flight>();

  const call = async (
    jobId: string,
    { text, lang }: { text: string; lang: SourceLanguage },
    signal: AbortSignal,
  ): Promise<CallResult> => {
    const startedAt = performance.now();
    // `auto`: name the language ourselves when we can tell — an LLM told "the language of the
    // transcript" once answered an English transcript in French. Otherwise it stays the LLM's call.
    const summaryLang = lang === 'auto' ? (detectLanguage(text) ?? 'auto') : lang;
    const step = await summarizeText(
      { text, ...(summaryLang !== 'auto' && { targetLang: summaryLang }), signal },
      { llmProvider, maxOutputTokens },
    );
    const response: SummaryResponse = {
      lang: summaryLang,
      summary: step.text,
      model: llmProvider.model,
      usage: { llmInputTokens: step.usage.inputTokens, llmOutputTokens: step.usage.outputTokens },
      processingMs: Math.round(performance.now() - startedAt),
    };
    // The job may have expired during the call; the waiting clients still get the summary.
    if (store.get(jobId)) {
      store.setSummary(jobId, response);
    }
    return { response, stats: { promptVersion: step.promptVersion, llmCalls: step.llmCalls } };
  };

  const startFlight = (jobId: string, source: { text: string; lang: SourceLanguage }): Flight => {
    const controller = new AbortController();
    const flight: Flight = {
      promise: call(jobId, source, controller.signal).finally(() => {
        // Succeeded or failed, the next request starts from the job again (stored or a retry).
        if (flights.get(jobId) === flight) {
          flights.delete(jobId);
        }
      }),
      controller,
      waiters: 0,
    };
    flights.set(jobId, flight);
    return flight;
  };

  return {
    async summarize(jobId, signal) {
      const job = store.get(jobId);
      if (!job) {
        throw jobNotFoundError();
      }
      const source = job.result && getSummarySource(job.result);
      if (job.status !== 'completed' || !source) {
        throw new HttpError(
          409,
          'SUMMARY_NOT_AVAILABLE',
          'A summary is available only for a finished transcript or translation.',
        );
      }
      if (job.summary) {
        return { response: job.summary, from: 'store' };
      }
      signal.throwIfAborted();

      const existing = flights.get(jobId);
      const flight = existing ?? startFlight(jobId, source);
      flight.waiters += 1;
      try {
        const { response, stats } = await untilAborted(flight.promise, signal);
        return existing ? { response, from: 'in-flight' } : { response, from: 'llm', stats };
      } finally {
        flight.waiters -= 1;
        // The last client went away: nobody will read the summary, stop paying for it.
        if (flight.waiters === 0 && signal.aborted) {
          flight.controller.abort(signal.reason);
        }
      }
    },
  };
}

/** Settles with `promise`, or rejects as soon as `signal` aborts — without cancelling `promise`. */
function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const onAbort = () => {
      reject(signal.reason as Error);
    };
    signal.addEventListener('abort', onAbort, { once: true });
    void promise.then(resolve, reject).finally(() => {
      signal.removeEventListener('abort', onAbort);
    });
  });
}
