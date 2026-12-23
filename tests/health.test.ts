import { describe, expect, it } from 'vitest';
import { getBootstrapStatus } from '../src/health.js';

describe('bootstrap status', () => {
  it('reports the server as healthy with the implemented local capabilities', () => {
    const status = getBootstrapStatus();

    expect(status.status).toBe('ok');
    expect(status.service).toBe('rcommander');
    expect(status.capabilities).toMatchObject({
      filesystem: true,
      commands: process.platform === 'win32',
      processes: true,
      resources: process.platform === 'win32',
      desktop: process.platform === 'win32'
    });
  });
});
