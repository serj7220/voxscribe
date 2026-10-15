export interface LlmInput {
  /** Role and rules. Stable per prompt version. */
  system: string;
  /** The user turn: task details plus the transcript wrapped in tags. */
  prompt: string;
  /** Hard cap on the output; hitting it is an error, not a silently cut result. */
  maxTokens: number;
  /** Aborts the provider call, e.g. when the client disconnects. */
  signal?: AbortSignal;
}

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
}

export interface LlmResult {
  text: string;
  usage: LlmUsage;
  /** Vendor stop reason, kept for the log (e.g. `end_turn`). */
  stopReason: string;
}

/**
 * Port between the API and a text LLM — same pattern as `TranscriptionProvider` (ADR-0002).
 * One single-turn completion: the services build the prompts, the provider only talks to the vendor.
 *
 * Implementations throw `UpstreamError` / `UpstreamTimeoutError` when the vendor fails or the
 * output was truncated, and `ProviderAbortedError` when `signal` fires.
 */
export interface LlmProvider {
  /** Model name reported to the client, e.g. `claude-sonnet-5`. */
  readonly model: string;
  complete(input: LlmInput): Promise<LlmResult>;
}
