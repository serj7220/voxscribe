import { getSummarySource, type SourceLanguage, type SummaryResponse } from '@voxscribe/shared';

import type { SummaryCall, SummaryRequester } from '../audit/record-summary';
import { toErrorResponse } from '../lib/error-response';
import { HttpError } from '../lib/http-error';
import { SUMMARIZE_PROMPT_VERSION } from '../prompts/summarize';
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
  /**
   * `signal` — the client went away; the call is aborted only if nobody else waits for it.
   * `requester` — who asks; the call this request starts is reported to `onCall` under it.
   */
  summarize(
    jobId: string,
    signal: AbortSignal,
    requester?: SummaryRequester,
  ): Promise<SummaryOutcome>;
}

export interface JobSummarizerDeps {
  store: JobStore;
  llmProvider: LlmProvider;
  maxOutputTokens: number;
  /**
   * Once per LLM call this summarizer started — completed, failed or aborted — for the audit
   * log. Not for a summary answered from the job or joined in flight (they cost nothing more).
   */
  onCall?: (call: SummaryCall) => void;
  /** Wall clock for `SummaryCall.finishedAt`; tests pin it. */
  now?: () => number;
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
  onCall,
  now = Date.now,
}: JobSummarizerDeps): JobSummarizer {
  const flights = new Map<string, Flight>();

  const call = async (
    jobId: string,
    { text, summaryLang }: { text: string; summaryLang: SourceLanguage },
    signal: AbortSignal,
  ): Promise<CallResult> => {
    const startedAt = performance.now();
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

  /** Reports the call this summarizer made; a summary of an empty transcript made none. */
  const report = (
    jobId: string,
    requester: SummaryRequester | undefined,
    call: Omit<SummaryCall, 'jobId' | 'requester' | 'model' | 'finishedAt'>,
  ) => {
    if (requester) {
      onCall?.({ jobId, requester, model: llmProvider.model, finishedAt: now(), ...call });
    }
  };

  const startFlight = (
    jobId: string,
    { text, lang }: { text: string; lang: SourceLanguage },
    requester: SummaryRequester | undefined,
  ): Flight => {
    const controller = new AbortController();
    // `auto`: name the language ourselves when we can tell — an LLM told "the language of the
    // transcript" once answered an English transcript in French. Otherwise it stays the LLM's call.
    const summaryLang = lang === 'auto' ? (detectLanguage(text) ?? 'auto') : lang;
    const startedAt = performance.now();
    const elapsedMs = () => Math.round(performance.now() - startedAt);
    const promise = call(jobId, { text, summaryLang }, controller.signal).then(
      (result) => {
        if (result.stats.llmCalls > 0) {
          const { usage, processingMs } = result.response;
          report(jobId, requester, {
            lang: summaryLang,
            promptVersion: result.stats.promptVersion,
            tokens: { in: usage.llmInputTokens, out: usage.llmOutputTokens },
            processingMs,
            status: 'completed',
          });
        }
        return result;
      },
      (error: unknown) => {
        report(jobId, requester, {
          lang: summaryLang,
          promptVersion: SUMMARIZE_PROMPT_VERSION,
          processingMs: elapsedMs(),
          ...(controller.signal.aborted
            ? { status: 'cancelled' as const }
            : { status: 'failed' as const, errorCode: toErrorResponse(error).code }),
        });
        throw error;
      },
    );
    const flight: Flight = {
      promise: promise.finally(() => {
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
    async summarize(jobId, signal, requester) {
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
      const flight = existing ?? startFlight(jobId, source, requester);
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
