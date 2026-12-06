import { describe, expect, it } from 'vitest';
import { DesktopToolError, desktopErrorCode, validateDesktopChord, validateDesktopKey, validateDesktopPoint } from '../src/desktop.js';

describe('desktop input validation', () => {
  it('accepts documented keys case-insensitively', () => {
    expect(validateDesktopKey('enter')).toBe('ENTER');
    expect(validateDesktopKey('f12')).toBe('F12');
    expect(validateDesktopKey('a')).toBe('A');
  });
  it('rejects arbitrary virtual keys and Windows keys', () => {
    expect(() => validateDesktopKey('0x5b')).toThrowError(DesktopToolError);
    expect(() => validateDesktopKey('WIN')).toThrowError('INVALID_KEY');
  });
  it('accepts bounded chords and rejects duplicate keys', () => {
    expect(validateDesktopChord(['ctrl','shift','a'])).toEqual(['CTRL','SHIFT','A']);
    expect(() => validateDesktopChord(['CTRL','CTRL'])).toThrowError('INVALID_CHORD');
    expect(() => validateDesktopChord(['CTRL','ALT','DELETE'])).toThrowError('PROHIBITED_KEY_SEQUENCE');
  });
  it('rejects empty and overlong chords', () => {
    expect(() => validateDesktopChord([])).toThrowError('INVALID_CHORD');
    expect(() => validateDesktopChord(['CTRL','ALT','SHIFT','A','B'])).toThrowError('INVALID_CHORD');
  });
  it('accepts points on attached monitors and rejects gaps/outside coordinates', () => {
    const monitors = [{ x: 0, y: 0, width: 1536, height: 864 }, { x: -1280, y: 0, width: 1280, height: 1024 }];
    expect(() => validateDesktopPoint(0, 0, monitors)).not.toThrow();
    expect(() => validateDesktopPoint(-1280, 1023, monitors)).not.toThrow();
    expect(() => validateDesktopPoint(1536, 0, monitors)).toThrowError('INVALID_COORDINATES');
    expect(() => validateDesktopPoint(-1, 1100, monitors)).toThrowError('INVALID_COORDINATES');
  });
  it('maps desktop failures to stable public error codes', () => {
    expect(desktopErrorCode(new DesktopToolError('STALE_WINDOW'))).toBe('STALE_WINDOW');
    expect(desktopErrorCode(new Error('sensitive internal detail'))).toBe('DESKTOP_OPERATION_FAILED');
  });

});
