import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createOperationContext } from '../src/operations/context.js';
import {
  PackageManagementError, validateNpmPackageSpec, validateChocolateyId,
  discoverPackageManagers, listNpmPackages, listChocolateyPackages,
  installNpmPackages, installChocolateyPackage, upgradeChocolateyPackages, uninstallChocolateyPackage
} from '../src/package-management.js';

const roots: string[] = [];
const contexts: ReturnType<typeof createOperationContext>[] = [];
afterEach(async () => {
  for (const context of contexts.splice(0)) context.dispose();
  for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true });
});
function operation() {
  const created = createOperationContext({ timeoutMs: 90_000 });
  contexts.push(created);
  return created.context;
}
async function npmProject(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'rcommander-package-'));
  roots.push(root);
  await writeFile(path.join(root, 'package.json'), JSON.stringify({
    name: 'rcommander-package-fixture', version: '1.0.0', private: true, dependencies: {}
  }), 'utf8');
  return root;
}

describe('package identifier validation', () => {
  it('accepts plain and scoped npm package specs with bounded versions', () => {
    expect(() => validateNpmPackageSpec('typescript')).not.toThrow();
    expect(() => validateNpmPackageSpec('typescript@6.0.3')).not.toThrow();
    expect(() => validateNpmPackageSpec('@modelcontextprotocol/server@2.4.0')).not.toThrow();
    expect(() => validateNpmPackageSpec('@scope/pkg@^1.2.0')).not.toThrow();
  });
  it('rejects flags, URLs, local paths, whitespace and shell/control characters', () => {
    for (const value of ['--global', 'https://example.invalid/pkg.tgz', 'file:../pkg', '../pkg', 'pkg name', 'pkg\u0000x', 'git+https://example.invalid/repo']) {
      expect(() => validateNpmPackageSpec(value)).toThrow(PackageManagementError);
    }
  });
  it('accepts Chocolatey IDs but rejects command-line syntax', () => {
    expect(() => validateChocolateyId('python3')).not.toThrow();
    expect(() => validateChocolateyId('visualstudio2026-buildtools')).not.toThrow();
    expect(() => validateChocolateyId('--yes')).toThrow(PackageManagementError);
    expect(() => validateChocolateyId('pkg; choco uninstall chocolatey')).toThrow(PackageManagementError);
  });
});

describe('npm package management', () => {
  it.skipIf(process.platform !== 'win32')('lists a project dependency tree without changing package files', async () => {
    const root = await npmProject();
    const result = await listNpmPackages('project', root, 0, operation());
    expect(result.project).toBe(await realpath(root));
    expect(result.packages).toBeTruthy();
    expect(result.exitCode).toBe(0);
  });
  it('rejects non-package specs before starting a mutation', async () => {
    const op = operation();
    const root = await npmProject();
    await expect(listNpmPackages('global', root, 0, op)).rejects.toMatchObject({ code: 'PROJECT_PATH_NOT_ALLOWED_FOR_GLOBAL_SCOPE' });
    await expect(installNpmPackages('global', undefined, ['--global'], 'prod', false, op))
      .rejects.toMatchObject({ code: 'INVALID_NPM_PACKAGE_SPEC' });
    await expect((await import('../src/package-management.js')).updateNpmPackages('global', undefined, ['is-number@7.0.0'], false, op))
      .rejects.toMatchObject({ code: 'PACKAGE_VERSION_NOT_ALLOWED_HERE' });
    await expect((await import('../src/package-management.js')).removeNpmPackages('global', undefined, ['is-number@7.0.0'], false, op))
      .rejects.toMatchObject({ code: 'PACKAGE_VERSION_NOT_ALLOWED_HERE' });
    expect(op.sideEffectState).toBe('NOT_STARTED');
  });
});

describe('installed package managers', () => {
  it.skipIf(process.platform !== 'win32')('discovers npm and reports the active Node runtime', async () => {
    const result = await discoverPackageManagers(operation());
    expect(result.node.hostRuntime).toBe(true);
    expect(result.node.path).toBe(process.execPath);
    expect(result.managers.find((item) => item.name === 'npm')?.available).toBe(true);
  });
  it.skipIf(process.platform !== 'win32')('lists installed Chocolatey packages read-only', async () => {
    const result = await listChocolateyPackages(operation());
    expect(result.exitCode).toBe(0);
    expect(result.stdout.toLowerCase()).toContain('chocolatey');
  });
  it.skipIf(process.platform !== 'win32')('blocks Chocolatey Node runtime packages on every Windows host', async () => {
    for (const id of ['nodejs', 'nodejs-lts', 'nodejs.install', 'nodejs-lts.install']) {
      await expect(installChocolateyPackage(id, undefined, operation())).rejects.toMatchObject({ code: 'NODE_RUNTIME_IN_USE' });
      await expect(upgradeChocolateyPackages([id], operation())).rejects.toMatchObject({ code: 'NODE_RUNTIME_IN_USE' });
      await expect(uninstallChocolateyPackage(id, operation())).rejects.toMatchObject({ code: 'NODE_RUNTIME_IN_USE' });
    }
  });
});


describe('npm package mutation integration', () => {
  it.skipIf(process.platform !== 'win32' || process.env.RCOMMANDER_PACKAGE_NETWORK_TEST !== '1')(
    'installs, updates and removes one registry package in a disposable project with lifecycle scripts disabled',
    async () => {
      const root = await npmProject();
      const installOperation = operation();
      const install = await installNpmPackages('project', root, ['is-number@7.0.0'], 'prod', false, installOperation);
      expect(installOperation.sideEffectState).toBe('COMPLETED');
      expect(install.exitCode).toBe(0);
      expect(install.scriptsAllowed).toBe(false);
      const manifest = JSON.parse(await (await import('node:fs/promises')).readFile(path.join(root, 'package.json'), 'utf8'));
      expect(manifest.dependencies['is-number']).toBe('^7.0.0');
      const updateOperation = operation();
      const update = await (await import('../src/package-management.js')).updateNpmPackages('project', root, ['is-number'], false, updateOperation);
      expect(updateOperation.sideEffectState).toBe('COMPLETED');
      expect(update.exitCode).toBe(0);
      const removeOperation = operation();
      const remove = await (await import('../src/package-management.js')).removeNpmPackages('project', root, ['is-number'], false, removeOperation);
      expect(removeOperation.sideEffectState).toBe('COMPLETED');
      expect(remove.exitCode).toBe(0);
      const after = JSON.parse(await (await import('node:fs/promises')).readFile(path.join(root, 'package.json'), 'utf8'));
      expect(after.dependencies?.['is-number']).toBeUndefined();
    }
  );
});
