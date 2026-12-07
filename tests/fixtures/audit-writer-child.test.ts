import { it } from 'vitest';
import { FileAuditWriter } from '../../src/security/audit.js';

const target = process.env.RCOMMANDER_AUDIT_CHILD_FILE;
if (target) {
  it('appends from an independent child process', async () => {
    await new FileAuditWriter(target).append({
      toolName: 'security-engine', action: 'read', decision: 'allow', outcome: 'success'
    });
  }, 30000);
} else {
  it.skip('child-process fixture is invoked only by its parent test');
}
