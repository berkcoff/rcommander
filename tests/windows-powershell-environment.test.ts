import { readFile } from 'node:fs/promises';
import { describe, expect, it } from 'vitest';

describe('Windows PowerShell 5.1 module isolation', () => {
  it.each([
    'rcommander-tunnel.ps1',
    'rcommander-host-supervisor.ps1'
  ])('prevents PowerShell 7 modules from shadowing Windows modules in %s', async (name) => {
    const source = await readFile(new URL(`../scripts/${name}`, import.meta.url), 'utf8');

    expect(source).toContain("$windowsPowerShellModulePaths = @(");
    expect(source).toContain("Documents\\WindowsPowerShell\\Modules");
    expect(source).toContain("ProgramFiles 'WindowsPowerShell\\Modules'");
    expect(source).toContain("System32\\WindowsPowerShell\\v1.0\\Modules");
    expect(source).toContain("$env:PSModulePath = $windowsPowerShellModulePaths -join ';'");
    expect(source).not.toContain("Program Files\\PowerShell\\7\\Modules");
  });
});
