import type { ReadStream, WriteStream } from 'node:tty';

export async function readHiddenSecret(
  prompt: string,
  input: NodeJS.ReadStream = process.stdin,
  output: NodeJS.WriteStream = process.stdout
): Promise<Buffer> {
  if (!input.isTTY || !output.isTTY || typeof input.setRawMode !== 'function') {
    throw new Error('A local interactive terminal is required; no graphical input window is created.');
  }

  const terminalInput = input as ReadStream;
  const terminalOutput = output as WriteStream;
  const wasRaw = terminalInput.isRaw ?? false;
  const bytes: number[] = [];
  terminalOutput.write(prompt);
  terminalInput.setRawMode(true);
  terminalInput.resume();

  return await new Promise<Buffer>((resolve, reject) => {
    let settled = false;
    const finish = (error?: Error) => {
      if (settled) return;
      settled = true;
      terminalInput.off('data', onData);
      terminalInput.setRawMode(wasRaw);
      terminalInput.pause();
      terminalOutput.write('\n');
      if (error) {
        bytes.fill(0);
        reject(error);
      } else {
        resolve(Buffer.from(bytes));
        bytes.fill(0);
      }
    };
    const onData = (chunk: Buffer | string) => {
      const inputBytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      for (const byte of inputBytes) {
        if (byte === 3) return finish(new Error('Secret input cancelled.'));
        if (byte === 10 || byte === 13) return finish();
        if (byte === 8 || byte === 127) {
          bytes.pop();
          continue;
        }
        if (byte < 33 || byte > 126) {
          return finish(new Error('Secret must contain printable ASCII characters only.'));
        }
        if (bytes.length >= 16 * 1024) return finish(new Error('Secret exceeds the supported size limit.'));
        bytes.push(byte);
      }
    };
    terminalInput.on('data', onData);
  });
}
