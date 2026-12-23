import { EventEmitter } from 'node:events';
import { describe, expect, it, vi } from 'vitest';
import { readHiddenSecret } from '../src/secrets/terminal.js';

function terminalFixture() {
  const input = new EventEmitter() as EventEmitter & {
    isTTY: boolean;
    isRaw: boolean;
    setRawMode: ReturnType<typeof vi.fn>;
    resume: ReturnType<typeof vi.fn>;
    pause: ReturnType<typeof vi.fn>;
  };
  input.isTTY = true;
  input.isRaw = false;
  input.setRawMode = vi.fn((value: boolean) => { input.isRaw = value; });
  input.resume = vi.fn();
  input.pause = vi.fn();
  const output = {
    isTTY: true,
    write: vi.fn(() => true)
  };
  return {
    input: input as unknown as NodeJS.ReadStream,
    output: output as unknown as NodeJS.WriteStream,
    inputMock: input,
    outputMock: output
  };
}

describe('hidden terminal secret input', () => {
  it('reads a pasted key without echoing any secret characters and restores terminal mode', async () => {
    const fixture = terminalFixture();
    const pending = readHiddenSecret('key: ', fixture.input, fixture.output);
    fixture.input.emit('data', Buffer.from('test_runtime_key_123'));
    fixture.input.emit('data', Buffer.from('\r'));
    const result = await pending;
    expect(result.toString('utf8')).toBe('test_runtime_key_123');
    expect(fixture.outputMock.write).toHaveBeenCalledWith('key: ');
    expect(fixture.outputMock.write).toHaveBeenCalledWith('\n');
    expect(fixture.outputMock.write).not.toHaveBeenCalledWith('test_runtime_key_123');
    expect(fixture.inputMock.setRawMode).toHaveBeenNthCalledWith(1, true);
    expect(fixture.inputMock.setRawMode).toHaveBeenLastCalledWith(false);
    result.fill(0);
  });

  it('supports backspace and rejects control-C without retaining partial input', async () => {
    const fixture = terminalFixture();
    const pending = readHiddenSecret('key: ', fixture.input, fixture.output);
    fixture.input.emit('data', Buffer.from('badx\x7fok'));
    fixture.input.emit('data', Buffer.from('\x03'));
    await expect(pending).rejects.toThrow('cancelled');
    expect(fixture.inputMock.setRawMode).toHaveBeenLastCalledWith(false);
    expect(fixture.outputMock.write).not.toHaveBeenCalledWith('badxok');
  });

  it('rejects non-TTY input before enabling raw mode', async () => {
    const fixture = terminalFixture();
    fixture.inputMock.isTTY = false;
    await expect(readHiddenSecret('key: ', fixture.input, fixture.output)).rejects.toThrow('interactive terminal');
    expect(fixture.inputMock.setRawMode).not.toHaveBeenCalled();
  });
});
