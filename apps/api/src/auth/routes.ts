import {
  type AuthProvidersResponse,
  AuthProvidersResponseSchema,
  type MeResponse,
  MeResponseSchema,
  UserSchema,
} from '@voxscribe/shared';
import { type Request, type Response, Router } from 'express';
import * as client from 'openid-client';

import type { QuotaTracker } from '../budget/quota';
import { type AccessLists, resolveAccess } from './access';
import type { AuthProvider, Identity } from './providers';
import { safeReturnTo } from './return-to';
import type { Sessions } from './session';
import type { LoginTransactions } from './transaction';

/** The SPA's login page shows a message for `?error=`; never a stack or a provider's text. */
const LOGIN_ERROR_PATH = '/login?error=AUTH_FAILED';

export interface AuthRouterOptions {
  providers: readonly AuthProvider[];
  sessions: Sessions;
  transactions: LoginTransactions;
  access: AccessLists;
  /** `APP_ORIGIN`: the callback URL is rebuilt from it, never from the `Host` header. */
  appOrigin: string;
  /** Lists the dev login among the providers (`AUTH_MODE=dev`). */
  devLogin: boolean;
  /** Today's minutes in `GET /api/me`. */
  quota: QuotaTracker;
}

/** Why a sign-in failed — for the log only; the browser always gets `AUTH_FAILED`. */
type FailureReason =
  | 'unknown_provider'
  | 'provider_unavailable'
  | 'no_transaction'
  | 'provider_mismatch'
  | 'provider_error'
  | 'email_not_verified';

export function createAuthRouter({
  providers,
  sessions,
  transactions,
  access,
  appOrigin,
  devLogin,
  quota,
}: AuthRouterOptions): Router {
  const router = Router();
  const byId = new Map(providers.map((provider) => [provider.id as string, provider]));

  const fail = (
    req: Request,
    res: Response,
    provider: string | undefined,
    reason: FailureReason,
    error?: unknown,
  ) => {
    // Never the code, the tokens or the provider's message: names and OAuth error codes only.
    req.log.warn({ provider, reason, ...describeError(error) }, 'Login failed');
    res.redirect(302, LOGIN_ERROR_PATH);
  };

  router.get('/auth/providers', (_req, res) => {
    const body: AuthProvidersResponse = AuthProvidersResponseSchema.parse({
      providers: [
        ...providers.map(({ id, label }) => ({ id, label })),
        ...(devLogin ? [{ id: 'dev', label: 'Dev login' }] : []),
      ],
    });
    res.json(body);
  });

  // A GET, because the browser navigates here (a full page load, not `fetch`) to leave for the
  // provider. It only starts a sign-in; nothing is signed in until the callback checks out.
  router.get('/auth/login/:provider', async (req, res) => {
    const provider = byId.get(req.params.provider);
    if (!provider) {
      fail(req, res, req.params.provider, 'unknown_provider');
      return;
    }

    // Fresh per sign-in: state ties the callback to this browser, nonce ties the id_token to
    // this sign-in, PKCE ties the code to whoever holds the verifier (only our server).
    const state = client.randomState();
    const nonce = client.randomNonce();
    const codeVerifier = client.randomPKCECodeVerifier();
    let url: URL;
    try {
      url = await provider.createAuthorizationUrl({
        state,
        nonce,
        codeChallenge: await client.calculatePKCECodeChallenge(codeVerifier),
      });
    } catch (error) {
      fail(req, res, provider.id, 'provider_unavailable', error);
      return;
    }

    await transactions.begin(req, res, {
      provider: provider.id,
      state,
      nonce,
      codeVerifier,
      returnTo: safeReturnTo(req.query['returnTo']),
    });
    res.redirect(302, url.href);
  });

  router.get('/auth/callback/:provider', async (req, res) => {
    const provider = byId.get(req.params.provider);
    // Taken (and cleared) first, whatever happens next: one transaction, one attempt.
    const transaction = await transactions.take(req, res);
    if (!provider) {
      fail(req, res, req.params.provider, 'unknown_provider');
      return;
    }
    if (!transaction) {
      fail(req, res, provider.id, 'no_transaction');
      return;
    }
    // Always equal while `oidc` is the only external provider; kept so that a second provider
    // can never complete a sign-in started with another one.
    // eslint-disable-next-line @typescript-eslint/no-unnecessary-condition
    if (transaction.provider !== provider.id) {
      fail(req, res, provider.id, 'provider_mismatch');
      return;
    }

    let identity: Identity;
    try {
      // Our registered redirect URI plus the query the provider added — it must match exactly.
      identity = await provider.handleCallback(new URL(req.originalUrl, appOrigin), transaction);
    } catch (error) {
      fail(req, res, provider.id, 'provider_error', error);
      return;
    }
    if (!identity.emailVerified || identity.email === '') {
      fail(req, res, provider.id, 'email_not_verified');
      return;
    }

    const email = identity.email.toLowerCase();
    const user = UserSchema.parse({
      id: `${identity.provider}:${identity.subject}`,
      provider: identity.provider,
      email,
      name: identity.name,
      ...(identity.avatarUrl !== undefined && { avatarUrl: identity.avatarUrl }),
      ...resolveAccess(email, access),
    });
    await sessions.start(req, res, user);
    req.log.info(
      { provider: user.provider, userId: user.id, role: user.role, allowed: user.allowed },
      'Login succeeded',
    );
    // A user who isn't allowed is signed in too: the SPA shows them who they are and what to do.
    res.redirect(302, transaction.returnTo);
  });

  router.post('/auth/logout', async (req, res) => {
    await sessions.end(req, res);
    if (req.user) {
      req.log.info({ userId: req.user.id }, 'Logout');
    }
    res.status(204).end();
  });

  // Never a 401: "who am I?" has an answer for everyone, possibly "nobody". The quota only for
  // someone who may use it.
  router.get('/me', (req, res) => {
    const { user } = req;
    const body: MeResponse = MeResponseSchema.parse({
      user: user ?? null,
      ...(user?.allowed && { quota: quota.quotaOf(user) }),
    });
    res.json(body);
  });

  return router;
}

function describeError(error: unknown): Record<string, unknown> {
  if (error === undefined) {
    return {};
  }
  if (!(error instanceof Error)) {
    return { errorName: typeof error };
  }
  return {
    errorName: error.name,
    // openid-client's own error codes (`OAUTH_…`) and the provider's OAuth error (`access_denied`).
    ...('code' in error && typeof error.code === 'string' && { errorCode: error.code }),
    ...('error' in error && typeof error.error === 'string' && { oauthError: error.error }),
  };
}
