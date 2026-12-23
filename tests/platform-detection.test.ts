import { describe, expect, it } from 'vitest';
import { detectPlatform } from '../src/platform/detection.js';

const facts = (overrides: Partial<Parameters<typeof detectPlatform>[0]> = {}) => ({
  platform: 'linux',
  architecture: 'x64',
  nodeVersion: 'v22.22.1',
  osVersion: '6.14.0',
  stdinIsTTY: true,
  stdoutIsTTY: true,
  env: { SHELL: '/bin/bash' },
  ...overrides
});

describe('platform detection', () => {
  it('normalizes Ubuntu/Linux runtime identity without assuming capabilities', () => {
    const result = detectPlatform(facts());
    expect(result.os).toBe('linux');
    expect(result.architecture).toBe('x64');
    expect(result.shell).toBe('bash');
    expect(result.desktopSession).toBe('headless');
    expect(result.capabilities.secret_store.state).toBe('unknown');
  });

  it('recognizes Windows independently of Linux path conventions', () => {
    const result = detectPlatform(facts({
      platform: 'win32',
      architecture: 'arm64',
      osVersion: '10.0.19045',
      env: { ComSpec: 'C:\\Windows\\System32\\cmd.exe' }
    }));
    expect(result.os).toBe('windows');
    expect(result.architecture).toBe('arm64');
    expect(result.shell).toBe('cmd');
    expect(result.desktopSession).toBe('unknown');
  });

  it('marks unknown operating systems unsupported', () => {
    expect(detectPlatform(facts({ platform: 'darwin' })).os).toBe('unsupported');
  });

  it('does not infer an active desktop or secret store from environment variables alone', () => {
    const result = detectPlatform(facts({ env: { DISPLAY: ':0' } }));
    expect(result.desktopSession).toBe('unknown');
    expect(result.capabilities.secret_store.state).toBe('unknown');
  });
});
