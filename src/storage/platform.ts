import * as windows from './windows.js';
import * as linux from './linux.js';

const adapter = process.platform === 'win32' ? windows : process.platform === 'linux' ? linux : undefined;

function unsupported(): never {
  throw new Error('Protected storage is unsupported on this operating system.');
}

export const resolveUserDataLocation = () => adapter?.resolveUserDataLocation() ?? unsupported();
export const assertNoReparsePoints = (targetPath: string) => adapter?.assertNoReparsePoints(targetPath) ?? unsupported();
export const verifyParentAcl = (targetPath: string, userSid: string) => adapter?.verifyParentAcl(targetPath, userSid) ?? unsupported();
export const applyAndVerifyAcl = (targetPath: string, kind: 'directory' | 'file', userSid: string) => adapter?.applyAndVerifyAcl(targetPath, kind, userSid) ?? unsupported();
export const verifyAcl = (targetPath: string, kind: 'directory' | 'file', userSid: string) => adapter?.verifyAcl(targetPath, kind, userSid) ?? unsupported();
export const applyAndVerifyAcls = (targets: readonly { path: string; kind: 'directory' | 'file' }[], userSid: string) => adapter?.applyAndVerifyAcls(targets, userSid) ?? unsupported();
export const verifyAcls = (targets: readonly { path: string; kind: 'directory' | 'file' }[], userSid: string) => adapter?.verifyAcls(targets, userSid) ?? unsupported();
export const copyManagedDirectoryTreeWithRobocopy = (source: string, destination: string) => adapter?.copyManagedDirectoryTreeWithRobocopy(source, destination) ?? unsupported();

export async function ensurePlatformStorageParents(location: import('./contracts.js').UserDataLocation): Promise<void> {
  if (process.platform === 'linux') await linux.ensureXdgBaseDirectories(location);
}
