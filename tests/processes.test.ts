import { afterEach, describe, expect, it } from 'vitest';
import { createOperationContext } from '../src/operations/context.js';
import { ProcessToolError, getProcessDetails, launchProcess, listProcesses, terminateProcess, waitForProcess } from '../src/processes.js';

const contexts: ReturnType<typeof createOperationContext>[] = [];
afterEach(() => { for (const context of contexts.splice(0)) context.dispose(); });
function operation() {
  const created = createOperationContext({ timeoutMs: 30_000 });
  contexts.push(created);
  return created.context;
}

describe('Windows process management', () => {
  it.skipIf(process.platform !== 'win32')('lists and inspects the current process without exposing command lines', async () => {
    const listed = await listProcesses('node.exe', 100, operation());
    expect(listed.processes.some((item) => item.pid === process.pid)).toBe(true);
    const details = await getProcessDetails(process.pid, operation());
    expect(details).toMatchObject({ pid: process.pid, name: expect.stringMatching(/node/i) });
    expect(details.creationTime.length).toBeGreaterThan(0);
    expect(details).not.toHaveProperty('commandLine');
  });

  it.skipIf(process.platform !== 'win32')('launches, terminates and waits for one exact child process', async () => {
    const launched = await launchProcess(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], process.cwd(), operation());
    expect(launched).toMatchObject({ started: true, alreadyExited: false, identityAvailable: true });
    if (!launched.creationTime) throw new Error('Launched child did not provide a creation-time identity.');
    const stopped = await terminateProcess(launched.pid, launched.creationTime, true, operation());
    expect(stopped).toMatchObject({ pid: launched.pid, terminationRequested: true, status: 'exited' });
    await expect(waitForProcess(launched.pid, launched.creationTime, 100, operation())).resolves.toMatchObject({ status: 'exited' });
  });

  it('rejects relative executable paths and protects the current Host process', async () => {
    await expect(launchProcess('node.exe', [], undefined, operation())).rejects.toMatchObject({ code: 'INVALID_EXECUTABLE_PATH' });
    await expect(terminateProcess(process.pid, 'not-used-for-protected-pid', true, operation())).rejects.toMatchObject({ code: 'PROTECTED_PROCESS' });
  });
});

describe('Linux process management', () => {
  it.skipIf(process.platform !== 'linux')('lists and inspects the current process without exposing command lines', async () => {
    const listed = await listProcesses('node', 100, operation());
    expect(listed.processes.some((item) => item.pid === process.pid)).toBe(true);
    const details = await getProcessDetails(process.pid, operation());
    expect(details).toMatchObject({ pid: process.pid, name: expect.stringMatching(/node/i) });
    expect(details.creationTime).toMatch(/^[0-9a-f-]+:\d+$/);
    expect(details).not.toHaveProperty('commandLine');
  });

  it.skipIf(process.platform !== 'linux')('launches, terminates and waits for one exact child process', async () => {
    const { realpath } = await import('node:fs/promises');
    const executable = await realpath(process.execPath);
    const launched = await launchProcess(executable, ['-e', 'setTimeout(() => {}, 30000)'], process.cwd(), operation());
    expect(launched).toMatchObject({ started: true, alreadyExited: false, identityAvailable: true });
    if (!launched.creationTime) throw new Error('Launched child did not provide a start-time identity.');
    const stopped = await terminateProcess(launched.pid, launched.creationTime, true, operation());
    expect(stopped).toMatchObject({ pid: launched.pid, terminationRequested: true, status: 'exited' });
    await expect(waitForProcess(launched.pid, launched.creationTime, 100, operation())).resolves.toMatchObject({ status: 'exited' });
  });
});
