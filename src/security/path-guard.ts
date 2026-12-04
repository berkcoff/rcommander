import { lstat, realpath } from 'node:fs/promises';
import path from 'node:path';
import type { PathOperation, PathRule } from './config.js';

export type PathDenialCode =
  | 'INVALID_PATH' | 'PATH_NOT_ABSOLUTE' | 'TRAVERSAL' | 'DEVICE_PATH'
  | 'UNC_NOT_ALLOWED' | 'ADS_NOT_ALLOWED' | 'RESERVED_NAME'
  | 'OUTSIDE_ROOT' | 'ROOT_UNAVAILABLE' | 'PATH_UNRESOLVABLE'
  | 'OPERATION_NOT_ALLOWED';

export type PathAuthorization =
  | { allowed: true; ruleId: string; canonicalPath: string; canonicalRoot: string }
  | { allowed: false; code: PathDenialCode };

function isWithin(root: string, candidate: string): boolean {
  const relative = path.win32.relative(root, candidate);
  return relative === '' || (!relative.startsWith('..\\') && relative !== '..' && !path.win32.isAbsolute(relative));
}

function validateWindowsPath(input: string): PathDenialCode | null {
  if (!input || input.includes('\0')) return 'INVALID_PATH';
  if (!path.win32.isAbsolute(input)) return 'PATH_NOT_ABSOLUTE';
  if (input.startsWith('\\\\?\\') || input.startsWith('\\\\.\\') || input.startsWith('\\??\\')) return 'DEVICE_PATH';
  if (input.startsWith('\\\\')) return 'UNC_NOT_ALLOWED';

  const segments = input.split(/[\\/]+/);
  if (segments.some((segment) => segment === '..')) return 'TRAVERSAL';

  const drivePrefix = /^[a-zA-Z]:/.test(input) ? 2 : 0;
  if (input.indexOf(':', drivePrefix) !== -1) return 'ADS_NOT_ALLOWED';

  const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
  if (segments.some((segment) => reserved.test(segment) || /[. ]$/.test(segment))) return 'RESERVED_NAME';

  return null;
}

async function resolveThroughExistingAncestor(candidate: string): Promise<string> {
  let cursor = path.win32.normalize(candidate);
  const suffix: string[] = [];

  for (;;) {
    try {
      await lstat(cursor);
      const resolved = await realpath(cursor);
      return path.win32.resolve(resolved, ...suffix.reverse());
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code !== 'ENOENT' && code !== 'ENOTDIR') throw error;
      const parent = path.win32.dirname(cursor);
      if (parent === cursor) throw error;
      suffix.push(path.win32.basename(cursor));
      cursor = parent;
    }
  }
}

/**
 * Preflight path boundary check. This does not eliminate TOCTOU races.
 * Any future filesystem adapter must revalidate the opened handle/final path.
 */
export async function authorizePath(
  rule: PathRule,
  operation: PathOperation,
  requestedPath: string
): Promise<PathAuthorization> {
  if (!rule.operations.includes(operation)) return { allowed: false, code: 'OPERATION_NOT_ALLOWED' };

  const inputError = validateWindowsPath(requestedPath);
  if (inputError) return { allowed: false, code: inputError };

  const rootError = validateWindowsPath(rule.root);
  if (rootError) return { allowed: false, code: 'ROOT_UNAVAILABLE' };

  try {
    const canonicalRoot = path.win32.resolve(await realpath(rule.root));
    const lexicalCandidate = path.win32.resolve(requestedPath);
    const lexicalRoot = path.win32.resolve(rule.root);

    if (!isWithin(lexicalRoot.toLowerCase(), lexicalCandidate.toLowerCase())) {
      return { allowed: false, code: 'OUTSIDE_ROOT' };
    }

    const canonicalPath = path.win32.resolve(await resolveThroughExistingAncestor(lexicalCandidate));
    if (!isWithin(canonicalRoot.toLowerCase(), canonicalPath.toLowerCase())) {
      return { allowed: false, code: 'OUTSIDE_ROOT' };
    }

    return { allowed: true, ruleId: rule.id, canonicalPath, canonicalRoot };
  } catch {
    return { allowed: false, code: 'PATH_UNRESOLVABLE' };
  }
}
