import { describe, expect, it } from 'vitest';
import { getBootstrapStatus } from '../src/health.js';

describe('bootstrap status', () => {
  it('reports the server as healthy without enabling OS capabilities', () => {
    const status = getBootstrapStatus();

    expect(status.status).toBe('ok');
    expect(status.service).toBe('zone-mcp');
    expect(Object.values(status.capabilities).every((enabled) => enabled === false)).toBe(true);
  });
});
