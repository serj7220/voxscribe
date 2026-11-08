import {
  type ApiErrorCode,
  type AuthProvidersResponse,
  AuthProvidersResponseSchema,
  type LogoutResponse,
  LogoutResponseSchema,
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

const LOGIN_PATH = '/login';

/** The SPA's login page shows a message for `?error=`; never a stack or a provider's text. */
const loginErrorPath = (code: Extract<ApiErrorCode, 'AUTH_FAILED' | 'EMAIL_NOT_VERIFIED'>) =>
  `${LOGIN_PATH}?error=${code}`;

/**
 * `?intent=signup` opens the IdP's sign-up screen instead of its sign-in. `screen_hint` is Auth0's
 * parameter; other IdPs ignore unknown parameters (OIDC Core 3.1.2.1), so there it falls back to
 * the sign-in page, which links to sign-up itself.
 */
const SIGNUP_PARAMS = { screen_hint: 'signup' } as const;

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

/** Why a sign-in failed — for the log; the browser gets `AUTH_FAILED` or `EMAIL_NOT_VERIFIED`. */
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
    res.redirect(
      302,
      loginErrorPath(reason === 'email_not_verified' ? 'EMAIL_NOT_VERIFIED' : 'AUTH_FAILED'),
    );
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
      url = await provider.createAuthorizationUrl(
        { state, nonce, codeChallenge: await client.calculatePKCECodeChallenge(codeVerifier) },
        req.query['intent'] === 'signup' ? SIGNUP_PARAMS : undefined,
      );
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
    // No session at all: an unverified email could belong to anyone — and land on an allowlist.
    if (!identity.emailVerified) {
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
    await sessions.start(req, res, user, identity.sessionId);
    req.log.info(
      { provider: user.provider, userId: user.id, role: user.role, allowed: user.allowed },
      'Login succeeded',
    );
    // A user who isn't allowed is signed in too: the SPA shows them who they are and what to do.
    res.redirect(302, transaction.returnTo);
  });

  // Ends our session, then sends the browser to the IdP to end its session too — otherwise the
  // next "Sign in" would silently reuse it and nobody could switch accounts.
  router.post('/auth/logout', async (req, res) => {
    const ended = await sessions.end(req, res);
    const provider = ended && byId.get(ended.user.provider);
    let redirectTo = LOGIN_PATH;
    if (provider) {
      try {
        const url = await provider.createLogoutUrl({
          ...(ended.idpSessionId !== undefined && { sessionId: ended.idpSessionId }),
          postLogoutRedirectUri: `${appOrigin}${LOGIN_PATH}`,
        });
        redirectTo = url?.href ?? LOGIN_PATH;
      } catch (error) {
        // Our session is gone either way; the IdP's stays until it expires.
        req.log.warn({ provider: provider.id, ...describeError(error) }, 'IdP logout unavailable');
      }
    }
    if (ended) {
      req.log.info({ userId: ended.user.id, idpLogout: redirectTo !== LOGIN_PATH }, 'Logout');
    }
    const body: LogoutResponse = LogoutResponseSchema.parse({ redirectTo });
    res.json(body);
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
