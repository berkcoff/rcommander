import { afterEach, describe, expect, it } from 'vitest';
import { createOperationContext } from '../src/operations/context.js';
import {
  ResourceToolError, getCpuResources, getMemoryResources, getStorageResources,
  getNetworkInterfaces, getNetworkConnections, listServices, getServiceDetails,
  listEnvironment, getEnvironmentVariable, getSystemConfig, controlService, setEnvironmentVariable, deleteEnvironmentVariable
} from '../src/resources.js';

const contexts: ReturnType<typeof createOperationContext>[] = [];
afterEach(() => { for (const context of contexts.splice(0)) context.dispose(); });
function operation() {
  const created = createOperationContext({ timeoutMs: 30_000 });
  contexts.push(created);
  return created.context;
}

describe('Windows resource inventory', () => {
  it.skipIf(process.platform !== 'win32')('returns bounded CPU, memory, storage, network, service and system snapshots', async () => {
    const cpu = await getCpuResources(operation());
    expect(Array.isArray(cpu.processors)).toBe(true);
    expect(cpu.logicalProcessorCount).toBeGreaterThan(0);
    expect(cpu.coreCount).toBeGreaterThan(0);

    const memory = await getMemoryResources(operation());
    expect(memory.physicalTotalBytes).toBeGreaterThan(0);
    expect(memory.physicalAvailableBytes).toBeGreaterThan(0);
    expect(memory.physicalUsedPercent).toBeGreaterThanOrEqual(0);

    const storage = await getStorageResources(operation());
    expect(Array.isArray(storage.disks)).toBe(true);
    expect(Array.isArray(storage.volumes)).toBe(true);

    const interfaces = await getNetworkInterfaces(operation());
    expect(Array.isArray(interfaces.interfaces)).toBe(true);
    expect(interfaces.interfaces.length).toBeLessThanOrEqual(100);
    expect(JSON.stringify(interfaces)).not.toContain('я┐╜');

    const connections = await getNetworkConnections(20, operation());
    expect(Array.isArray(connections.tcp)).toBe(true);
    expect(Array.isArray(connections.udp)).toBe(true);
    expect(connections.tcp.length).toBeLessThanOrEqual(20);
    expect(connections.udp.length).toBeLessThanOrEqual(20);

    const services = await listServices('', 20, operation());
    expect(Array.isArray(services.services)).toBe(true);
    expect(services.services.length).toBeLessThanOrEqual(20);
    expect(JSON.stringify(services)).not.toContain('я┐╜');
    if (services.services.length > 0) {
      const details = await getServiceDetails(services.services[0].name, operation());
      expect(details.found).toBe(true);
      expect(details.name).toBe(services.services[0].name);
    }

    const environment = await listEnvironment('process', 50, operation());
    expect(Array.isArray(environment.variables)).toBe(true);
    expect(environment.variables.length).toBeLessThanOrEqual(50);

    const pathVariable = await getEnvironmentVariable('process', 'PATH', operation());
    expect(pathVariable.found).toBe(true);
    expect(pathVariable.redacted).toBe(false);
    expect(typeof pathVariable.value).toBe('string');

    const config = await getSystemConfig(operation());
    expect(typeof config.computerName).toBe('string');
    expect(typeof config.osVersion).toBe('string');
    expect(typeof config.timeZoneId).toBe('string');
    expect(JSON.stringify(config)).not.toContain('я┐╜');
    expect(config.uptimeSeconds).toBeGreaterThan(0);
  });

  it.skipIf(process.platform !== 'win32')('redacts secret-like environment variable names without returning their values', async () => {
    const name = 'RCOMMANDER_TEST_SECRET';
    const previous = process.env[name];
    process.env[name] = 'fixture-secret-value';
    try {
      const result = await getEnvironmentVariable('process', name, operation());
      expect(result).toMatchObject({ found: true, redacted: true, value: null });
      expect(JSON.stringify(result)).not.toContain('fixture-secret-value');
    } finally {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    }
  });

  it.skipIf(process.platform !== 'win32')('sets and deletes one exact process environment variable and protects RCommander service control', async () => {
    const name = 'RCOMMANDER_RESOURCE_TEST_VALUE';
    const previous = process.env[name];
    try {
      const set = await setEnvironmentVariable('process', name, 'temporary-value', operation());
      expect(set).toMatchObject({ scope: 'Process', name, changed: true });
      expect(process.env[name]).toBe('temporary-value');
      const read = await getEnvironmentVariable('process', name, operation());
      expect(read).toMatchObject({ found: true, value: 'temporary-value', redacted: false });
      const deleted = await deleteEnvironmentVariable('process', name, operation());
      expect(deleted).toMatchObject({ scope: 'Process', name, deleted: true });
      expect(process.env[name]).toBeUndefined();
      await expect(controlService('RCommanderHost', 'stop', operation())).rejects.toMatchObject({ code: 'PROTECTED_SERVICE' });
    } finally {
      if (previous === undefined) delete process.env[name];
      else process.env[name] = previous;
    }
  });

  it.skipIf(process.platform !== 'win32')('sets and deletes one exact user-scoped environment variable and restores prior state', async () => {
    const name = 'RCOMMANDER_RESOURCE_USER_TEST';
    const previous = await getEnvironmentVariable('user', name, operation());
    try {
      const set = await setEnvironmentVariable('user', name, 'temporary-user-value', operation());
      expect(set).toMatchObject({ scope: 'User', name, changed: true });
      const read = await getEnvironmentVariable('user', name, operation());
      expect(read).toMatchObject({ found: true, value: 'temporary-user-value', redacted: false });
    } finally {
      if (previous.found && typeof previous.value === 'string') {
        await setEnvironmentVariable('user', name, previous.value, operation());
      } else {
        await deleteEnvironmentVariable('user', name, operation());
      }
    }
    const after = await getEnvironmentVariable('user', name, operation());
    if (previous.found && typeof previous.value === 'string') expect(after.value).toBe(previous.value);
    else expect(after.found).toBe(false);
  });

  it('rejects invalid resource limits and environment names', async () => {
    await expect(getNetworkConnections(201, operation())).rejects.toMatchObject({ code: 'INVALID_LIMIT' });
    await expect(listServices('', 0, operation())).rejects.toMatchObject({ code: 'INVALID_LIMIT' });
    await expect(getEnvironmentVariable('process', 'BAD=NAME', operation())).rejects.toBeInstanceOf(ResourceToolError);
  });
});
