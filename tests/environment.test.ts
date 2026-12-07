import { describe, expect, it } from 'vitest';
import { sanitizeSensitiveEnvironment } from '../src/security/environment.js';

describe('runtime environment sanitization', () => {
  it('removes the Tunnel Client control-plane credential before MCP tools can spawn child processes', () => {
    const environment: NodeJS.ProcessEnv = {
      CONTROL_PLANE_API_KEY: 'fixture-secret-must-not-survive',
      RCOMMANDER_TEST_VALUE: 'preserve'
    };

    sanitizeSensitiveEnvironment(environment);

    expect(environment.CONTROL_PLANE_API_KEY).toBeUndefined();
    expect(environment.RCOMMANDER_TEST_VALUE).toBe('preserve');
  });

  it('is idempotent when no tunnel credential is present', () => {
    const environment: NodeJS.ProcessEnv = { PATH: 'fixture-path' };
    expect(() => sanitizeSensitiveEnvironment(environment)).not.toThrow();
    expect(environment).toEqual({ PATH: 'fixture-path' });
  });
});
