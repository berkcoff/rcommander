import { describe, expect, it } from 'vitest';
import { resolveXdgPaths } from '../src/platform/xdg-paths.js';

describe('XDG path resolution', () => {
  it('uses XDG defaults when overrides are absent', () => {
    expect(resolveXdgPaths('/home/tester', {})).toEqual({
      config: '/home/tester/.config/rcommander',
      data: '/home/tester/.local/share/rcommander',
      state: '/home/tester/.local/state/rcommander',
      cache: '/home/tester/.cache/rcommander'
    });
  });

  it('honors absolute XDG overrides', () => {
    expect(resolveXdgPaths('/home/tester', {
      XDG_CONFIG_HOME: '/mnt/config',
      XDG_DATA_HOME: '/mnt/data',
      XDG_STATE_HOME: '/mnt/state',
      XDG_CACHE_HOME: '/mnt/cache',
      XDG_RUNTIME_DIR: '/run/user/1000'
    })).toEqual({
      config: '/mnt/config/rcommander',
      data: '/mnt/data/rcommander',
      state: '/mnt/state/rcommander',
      cache: '/mnt/cache/rcommander',
      runtime: '/run/user/1000/rcommander'
    });
  });

  it('ignores relative overrides and falls back to XDG defaults', () => {
    expect(resolveXdgPaths('/home/tester', {
      XDG_CONFIG_HOME: 'relative/config',
      XDG_DATA_HOME: '../data',
      XDG_STATE_HOME: '',
      XDG_CACHE_HOME: 'cache',
      XDG_RUNTIME_DIR: 'runtime'
    })).toEqual({
      config: '/home/tester/.config/rcommander',
      data: '/home/tester/.local/share/rcommander',
      state: '/home/tester/.local/state/rcommander',
      cache: '/home/tester/.cache/rcommander'
    });
  });

  it('rejects a non-absolute home directory', () => {
    expect(() => resolveXdgPaths('home/tester', {})).toThrow(TypeError);
  });
});
