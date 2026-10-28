import type { RequestHandler } from 'express';

import { HttpError } from '../lib/http-error';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * CSRF protection without tokens: a state-changing request must say it comes from our own page.
 *
 * Browsers send `Origin` with every POST/PUT/PATCH/DELETE, and a page can't forge it. Together
 * with `SameSite=Lax` (another site's form POST arrives without our cookie anyway) that covers
 * CSRF — and the rule is the same for every route, so none can forget it. `Referer` is the
 * fallback for the rare client that sends no `Origin`; a request with neither is refused,
 * since we can't tell where it came from. Safe methods change nothing and pass (they also
 * carry the SSE stream, which can't set headers).
 */
export function originCheck(appOrigin: string): RequestHandler {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }
    if (requestOrigin(req.get('Origin'), req.get('Referer')) !== appOrigin) {
      throw new HttpError(
        403,
        'CSRF_REJECTED',
        'This request did not come from the VoxScribe page and was refused.',
      );
    }
    next();
  };
}

function requestOrigin(
  origin: string | undefined,
  referer: string | undefined,
): string | undefined {
  // `Origin: null` (sandboxed frames, some redirects) never equals a real origin.
  if (origin !== undefined) {
    return origin;
  }
  if (referer === undefined) {
    return undefined;
  }
  try {
    return new URL(referer).origin;
  } catch {
    return undefined;
  }
}
