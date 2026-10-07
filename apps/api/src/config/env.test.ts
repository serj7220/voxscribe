import { afterEach, describe, expect, it, vi } from 'vitest';

import { loadEnv } from './env';

describe('loadEnv', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('applies defaults to an empty environment', () => {
    expect(loadEnv({})).toEqual({ NODE_ENV: 'development', PORT: 3000, LOG_LEVEL: 'info' });
  });

  it('coerces PORT from a string', () => {
    expect(loadEnv({ PORT: '8080' }).PORT).toBe(8080);
  });

  it('exits with a readable message on invalid input', () => {
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('process.exit called');
    });
    const stderr = vi.spyOn(console, 'error').mockImplementation(() => undefined);

    expect(() => loadEnv({ PORT: 'not-a-port', LOG_LEVEL: 'loud' })).toThrow('process.exit called');
    expect(exit).toHaveBeenCalledWith(1);
    expect(stderr).toHaveBeenCalledWith(expect.stringMatching(/PORT[\s\S]*LOG_LEVEL/));
  });
});
