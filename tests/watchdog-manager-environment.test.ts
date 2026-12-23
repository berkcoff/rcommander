import { describe, expect, it } from 'vitest';
import { createWatchdogDaemonEnvironment } from '../src/watchdog/environment.js';

describe('Watchdog daemon environment', () => {
  it('preserves the Windows executable extension search path', () => {
    const environment = createWatchdogDaemonEnvironment({
      PATH: 'C:\\Windows\\System32',
      SystemRoot: 'C:\\Windows',
      PATHEXT: '.COM;.EXE;.BAT;.CMD'
    });
    expect(environment.PATHEXT).toBe('.COM;.EXE;.BAT;.CMD');
  });

  it('passes only the explicit runtime allowlist', () => {
    const environment = createWatchdogDaemonEnvironment({
      PATH: 'C:\\Windows\\System32',
      PATHEXT: '.EXE',
      OPENAI_API_KEY: 'must-not-be-inherited',
      CONTROL_PLANE_API_KEY: 'must-not-be-inherited'
    });
    expect(environment.PATH).toBe('C:\\Windows\\System32');
    expect(environment.PATHEXT).toBe('.EXE');
    expect(environment.OPENAI_API_KEY).toBeUndefined();
    expect(environment.CONTROL_PLANE_API_KEY).toBeUndefined();
  });
});
