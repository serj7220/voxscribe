import type { z } from 'zod';

import { ApiRequestError, parseApiResponse } from './client';

export interface UploadProgress {
  loaded: number;
  total: number;
}

export interface UploadOptions<TSchema extends z.ZodType> {
  /** Path under `/api`, e.g. `/jobs`. */
  path: string;
  body: FormData;
  schema: TSchema;
  onProgress?: (progress: UploadProgress) => void;
  signal?: AbortSignal;
}

/**
 * POSTs a multipart body and reports how much of it has been sent.
 *
 * `XMLHttpRequest`, not `fetch`: fetch has no upload progress. (Streaming request bodies would
 * allow counting bytes, but they need HTTP/2 and `duplex: 'half'`, and Firefox and Safari don't
 * support them.) The response goes through the same `parseApiResponse` as `apiFetch`, so callers
 * see the same validated data and the same `ApiRequestError`s. Aborting `signal` cancels the
 * upload and rejects with `signal.reason`, as fetch does.
 */
export function uploadWithProgress<TSchema extends z.ZodType>({
  path,
  body,
  schema,
  onProgress,
  signal,
}: UploadOptions<TSchema>): Promise<z.output<TSchema>> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason as Error);
      return;
    }

    const xhr = new XMLHttpRequest();
    const onAbort = () => {
      xhr.abort();
    };
    const cleanUp = () => {
      signal?.removeEventListener('abort', onAbort);
    };

    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) {
        onProgress?.({ loaded: event.loaded, total: event.total });
      }
    });
    xhr.addEventListener('load', () => {
      cleanUp();
      // A body that isn't JSON (e.g. a proxy error page) is treated as missing.
      let parsed: unknown;
      try {
        parsed = JSON.parse(xhr.responseText);
      } catch {
        parsed = undefined;
      }
      try {
        resolve(
          parseApiResponse(xhr.status, parsed, schema, {
            retryAfter: xhr.getResponseHeader('Retry-After'),
          }),
        );
      } catch (error) {
        reject(error instanceof Error ? error : new Error('Unexpected error', { cause: error }));
      }
    });
    xhr.addEventListener('error', () => {
      cleanUp();
      reject(new ApiRequestError(0, 'NETWORK_ERROR', 'Could not reach the server'));
    });
    xhr.addEventListener('abort', () => {
      cleanUp();
      reject(signal?.reason as Error);
    });

    signal?.addEventListener('abort', onAbort, { once: true });
    xhr.open('POST', `/api${path}`);
    // No Content-Type: the browser sets it with the multipart boundary.
    xhr.send(body);
  });
}
