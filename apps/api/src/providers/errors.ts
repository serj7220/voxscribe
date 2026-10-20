/**
 * Provider-neutral errors shared by every AI provider (transcription, LLM). Routes and the error
 * handler depend on these, never on vendor SDK errors.
 */

/**
 * The vendor returned an error or could not be reached. `cause` keeps the original error for
 * the log; the message never contains credentials.
 */
export class UpstreamError extends Error {
  override readonly name: string = 'UpstreamError';

  constructor(
    /** Vendor name, e.g. `openai`. */
    readonly provider: string,
    message: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
  }
}

/** The vendor did not answer within the configured timeout. */
export class UpstreamTimeoutError extends UpstreamError {
  override readonly name: string = 'UpstreamTimeoutError';
}

/**
 * The vendor refused the input itself (a 4xx about the request, e.g. audio longer than the model
 * accepts). Unlike other upstream failures, sending the same input again won't help.
 */
export class UpstreamRejectedError extends UpstreamError {
  override readonly name: string = 'UpstreamRejectedError';
}

/**
 * The call was cancelled through the input's `signal` (the client went away).
 * Not a failure of the vendor, so it is deliberately not an `UpstreamError`.
 */
export class ProviderAbortedError extends Error {
  override readonly name = 'ProviderAbortedError';
}
