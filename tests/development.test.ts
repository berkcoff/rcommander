import { afterEach, describe, expect, it } from 'vitest';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createOperationContext } from '../src/operations/context.js';
import {
  DevelopmentToolError, getGitStatus, getGitDiff, getGitLog, getGitBranches,
  createGitBranch, switchGitBranch, deleteGitBranch, stageGitPaths, unstageGitPaths,
  createGitCommit, getDevelopmentEnvironment, listProjectScripts, runProjectScript
} from '../src/development.js';

const roots: string[] = [];
const GIT = process.platform === 'win32' ? 'git.exe' : 'git';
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
async function gitRepo(): Promise<string> {
  const root = await mkdtemp(path.join(tmpdir(), 'rcommander-git-'));
  roots.push(root);
  execFileSync(GIT, ['init', '-q', root]);
  execFileSync(GIT, ['-C', root, 'config', 'user.name', 'RCommander Test']);
  execFileSync(GIT, ['-C', root, 'config', 'user.email', 'rcommander-test@example.invalid']);
  execFileSync(GIT, ['-C', root, 'config', 'core.autocrlf', 'false']);
  await writeFile(path.join(root, 'tracked.txt'), 'initial' + String.fromCharCode(10), 'utf8');
  execFileSync(GIT, ['-C', root, 'add', '--', 'tracked.txt']);
  execFileSync(GIT, ['-C', root, 'commit', '-m', 'initial']);
  return root;
}

describe('Git development workflows', () => {
  it.skipIf(process.platform !== 'win32')('inspects status, diff, history and branches', async () => {
    const root = await gitRepo();
    await writeFile(path.join(root, 'tracked.txt'), 'changed' + String.fromCharCode(10), 'utf8');
    const status = await getGitStatus(root, operation());
    expect(status.branch).toBeTruthy();
    expect(status.entries.some((line: string) => line.includes('tracked.txt'))).toBe(true);
    const diff = await getGitDiff(root, false, ['tracked.txt'], operation());
    expect(diff.diff).toContain('+changed');
    const log = await getGitLog(root, 5, operation());
    expect(log.commits[0]?.subject).toBe('initial');
    const branches = await getGitBranches(root, operation());
    expect(branches.branches.some((branch: any) => branch.current)).toBe(true);
  });

  it.skipIf(process.platform !== 'win32')('stages and unstages only explicitly selected paths and commits only the current index', async () => {
    const root = await gitRepo();
    await writeFile(path.join(root, 'tracked.txt'), 'updated' + String.fromCharCode(10), 'utf8');
    await writeFile(path.join(root, 'keep-untracked.txt'), 'keep' + String.fromCharCode(10), 'utf8');
    await stageGitPaths(root, ['tracked.txt'], operation());
    const staged = await getGitDiff(root, true, [], operation());
    expect(staged.diff).toContain('updated');
    await unstageGitPaths(root, ['tracked.txt'], operation());
    expect((await getGitDiff(root, true, [], operation())).diff).toBe('');
    await stageGitPaths(root, ['tracked.txt'], operation());
    const commit = await createGitCommit(root, 'update tracked file', operation());
    expect(commit.commit).toMatch(/^[0-9a-f]{40,64}$/i);
    const status = await getGitStatus(root, operation());
    expect(status.entries.some((line: string) => line.includes('keep-untracked.txt'))).toBe(true);
    expect(execFileSync(GIT, ['-C', root, 'show', 'HEAD:tracked.txt'], { encoding: 'utf8' })).toBe('updated' + String.fromCharCode(10));
  });

  it.skipIf(process.platform !== 'win32')('creates, switches and safely deletes a branch', async () => {
    const root = await gitRepo();
    await createGitBranch(root, 'fixture-topic', operation());
    await switchGitBranch(root, 'fixture-topic', operation());
    expect((await getGitBranches(root, operation())).current).toBe('fixture-topic');
    await expect(deleteGitBranch(root, 'fixture-topic', operation())).rejects.toMatchObject({ code: 'CANNOT_DELETE_CURRENT_BRANCH' });
    await switchGitBranch(root, 'master', operation()).catch(async () => switchGitBranch(root, 'main', operation()));
    await deleteGitBranch(root, 'fixture-topic', operation());
    expect((await getGitBranches(root, operation())).branches.some((branch: any) => branch.name === 'fixture-topic')).toBe(false);
  });

  it('rejects non-root repository paths and invalid explicit pathspecs', async () => {
    const root = await gitRepo();
    await expect(getGitStatus(path.join(root, 'missing'), operation())).rejects.toBeInstanceOf(DevelopmentToolError);
    await expect(stageGitPaths(root, ['../outside.txt'], operation())).rejects.toMatchObject({ code: 'INVALID_GIT_PATH' });
    await expect(stageGitPaths(root, ['.'], operation())).rejects.toMatchObject({ code: 'INVALID_GIT_PATH' });
  });
});

describe('Node.js and npm workflows', () => {
  it.skipIf(process.platform !== 'win32')('discovers installed tools and lists/runs only declared package scripts', async () => {
    const env = await getDevelopmentEnvironment(operation());
    expect(typeof env.versions.node).toBe('string');
    expect(typeof env.versions.npm).toBe('string');
    expect(typeof env.versions.git).toBe('string');

    const root = await mkdtemp(path.join(tmpdir(), 'rcommander-npm-'));
    roots.push(root);
    await writeFile(path.join(root, 'package.json'), JSON.stringify({
      name: 'rcommander-fixture',
      version: '1.0.0',
      private: true,
      scripts: { fixture: 'node -e "process.stdout.write(\'fixture-ok\')"' }
    }), 'utf8');
    const scripts = await listProjectScripts(root);
    expect(scripts.scripts.fixture).toContain('node -e');
    const result = await runProjectScript(root, 'fixture', [], operation());
    expect(result.exitCode).toBe(0);
    expect(result.stdout).toContain('fixture-ok');
    await expect(runProjectScript(root, 'missing', [], operation())).rejects.toMatchObject({ code: 'NPM_SCRIPT_NOT_FOUND' });
  });
});
