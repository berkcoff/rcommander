import { open } from 'node:fs/promises';
import { it } from 'vitest';

const lockPath = process.env.RCOMMANDER_AUDIT_LOCK_HOLDER_PATH;
if (lockPath) {
  it('holds the writer lock until the parent terminates this process', async () => {
    const handle = await open(lockPath, 'wx', 0o600);
    await handle.writeFile('CRASHED_WRITER_LOCK');
    await handle.sync();
    await new Promise<void>(() => undefined);
  }, 60000);
} else {
  it.skip('lock-holder fixture is invoked only by its parent test');
}
