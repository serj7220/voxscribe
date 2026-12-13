import { describe, expect, it } from 'vitest';

import { ApiRequestError } from '../../api/client';
import { FileTooLargeError } from '../media/prepare-upload';
import { describeJobFailure, describeTranscribeError } from './error-notice';
import { QuotaExceededError } from './quota-check';

describe('describeTranscribeError', () => {
  it('tells the user the server is updating when the proxy answers instead of the API', () => {
    const notice = describeTranscribeError(
      new ApiRequestError(502, 'SERVICE_UNAVAILABLE', 'The API is unavailable'),
    );

    expect(notice).toMatchObject({
      kind: 'unavailable',
      title: 'VoxScribe is updating',
      tone: 'warning',
      canRetry: true,
    });
    expect(notice.message).toMatch(/try again in a minute/i);
  });

  it('offers a retry when the network is down', () => {
    expect(
      describeTranscribeError(new ApiRequestError(0, 'NETWORK_ERROR', 'offline')),
    ).toMatchObject({ kind: 'offline', canRetry: true });
  });

  it.each([
    [90, /try again in 2 minutes/],
    [30, /try again in a minute/],
    [undefined, /wait a moment/],
  ])('says when to try again after a rate limit (Retry-After %s s)', (retryAfterSec, text) => {
    const notice = describeTranscribeError(
      new ApiRequestError(429, 'RATE_LIMITED', 'Slow down', 'r1', retryAfterSec),
    );

    expect(notice).toMatchObject({ kind: 'rateLimited', canRetry: false });
    expect(notice.message).toMatch(text);
  });

  it('shows when the quota resets and offers no retry', () => {
    const notice = describeTranscribeError(new QuotaExceededError(0, undefined), {
      quotaResetsAt: '2026-10-18T00:00:00.000Z',
    });

    expect(notice).toMatchObject({ kind: 'quota', title: 'No minutes left today' });
    expect(notice.canRetry).toBe(false);
    expect(notice.message).toMatch(/Minutes reset at/);
  });

  it('treats a file the browser refused as a file problem', () => {
    expect(describeTranscribeError(new FileTooLargeError(500 * 1024 * 1024))).toMatchObject({
      kind: 'file',
      canRetry: false,
      message: 'The file is too large. The limit is 500 MB.',
    });
  });

  it('falls back to a generic error with a retry', () => {
    expect(describeTranscribeError(new Error('boom'))).toMatchObject({
      kind: 'generic',
      canRetry: true,
    });
  });
});

describe('describeJobFailure', () => {
  it('describes a job cut off by a deploy as the server updating', () => {
    expect(describeJobFailure('SERVER_RESTARTING')).toMatchObject({
      kind: 'unavailable',
      canRetry: true,
    });
  });

  it('names the server’s duration limit for a recording that is too long', () => {
    expect(describeJobFailure('MEDIA_TOO_LONG', { maxDurationSec: 60 })).toMatchObject({
      kind: 'file',
      message: 'The recording is too long. The limit is 1 minute.',
    });
  });
});
