import { describe, expect, it } from 'vitest';

import {
  createFakeIssuer,
  FAKE_CLIENT_ID,
  FAKE_CLIENT_SECRET,
  FAKE_ISSUER,
} from '../../test/fake-oidc-issuer';
import { createAuthProviders } from '.';

const CONFIG = {
  issuer: FAKE_ISSUER,
  clientId: FAKE_CLIENT_ID,
  clientSecret: FAKE_CLIENT_SECRET,
  label: 'Auth0',
};

describe('createAuthProviders', () => {
  it('has no provider without an OIDC client', () => {
    expect(createAuthProviders(undefined, 'http://localhost:5173')).toEqual([]);
  });

  it('builds the OIDC provider with its callback on our own origin', async () => {
    const idp = createFakeIssuer();
    const [provider, ...others] = createAuthProviders(CONFIG, 'https://voxscribe.example.com', {
      fetch: idp.fetch,
    });

    expect(others).toEqual([]);
    expect(provider).toMatchObject({ id: 'oidc', label: 'Auth0' });
    const url = await provider?.createAuthorizationUrl({
      state: 's',
      nonce: 'n',
      codeChallenge: 'c',
    });
    expect(url?.searchParams.get('redirect_uri')).toBe(
      'https://voxscribe.example.com/api/auth/callback/oidc',
    );
  });
});
