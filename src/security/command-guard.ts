import path from 'node:path';
import type { CommandProfile } from './config.js';

export type CommandValidation =
  | { valid: true; executable: string; workingDirectory: string; args: string[]; shell: false; timeoutMs: number; maxOutputBytes: number }
  | { valid: false; code: 'PROFILE_INVALID' | 'WORKING_DIRECTORY_OUTSIDE_PROFILE' | 'UNKNOWN_ARGUMENT' | 'MISSING_ARGUMENT' | 'INVALID_ARGUMENT' | 'SHELL_METACHARACTER' };

const platformPath = process.platform === 'win32' ? path.win32 : path.posix;
const shellMetacharacters = /[&|<>^%!?$"'(){};\r\n]/;

function isSafeLocalAbsolutePath(value: string): boolean {
  return path.win32.isAbsolute(value) &&
    !/^\\\\/.test(value) &&
    value.indexOf(':', 2) === -1 &&
    !value.includes('\0');
}

function withinDirectory(root: string, candidate: string): boolean {
  const relative = path.win32.relative(path.win32.resolve(root).toLowerCase(), path.win32.resolve(candidate).toLowerCase());
  return relative === '' || (!relative.startsWith('..\\') && relative !== '..' && !path.win32.isAbsolute(relative));
}

export function validateCommandInvocation(
  profile: CommandProfile,
  input: Record<string, unknown>,
  requestedWorkingDirectory: string
): CommandValidation {
  if (profile.shell !== false ||
      !isSafeLocalAbsolutePath(profile.executable) ||
      !isSafeLocalAbsolutePath(profile.workingDirectory)) {
    return { valid: false, code: 'PROFILE_INVALID' };
  }

  if (!isSafeLocalAbsolutePath(requestedWorkingDirectory) ||
      !withinDirectory(profile.workingDirectory, requestedWorkingDirectory)) {
    return { valid: false, code: 'WORKING_DIRECTORY_OUTSIDE_PROFILE' };
  }

  for (const key of Object.keys(input)) {
    if (!Object.hasOwn(profile.arguments, key)) return { valid: false, code: 'UNKNOWN_ARGUMENT' };
  }

  const args: string[] = [];
  for (const [name, spec] of Object.entries(profile.arguments)) {
    const value = input[name];
    if (value === undefined) {
      if (spec.required) return { valid: false, code: 'MISSING_ARGUMENT' };
      continue;
    }

    if (spec.kind === 'string') {
      if (typeof value !== 'string' || value.length > (spec.maxLength ?? 4096) ||
          !spec.allowedValues || !spec.allowedValues.includes(value)) {
        return { valid: false, code: 'INVALID_ARGUMENT' };
      }
      if (shellMetacharacters.test(value)) return { valid: false, code: 'SHELL_METACHARACTER' };
      args.push(value);
    } else if (spec.kind === 'integer') {
      if (typeof value !== 'number' || !Number.isSafeInteger(value) ||
          (spec.min !== undefined && value < spec.min) ||
          (spec.max !== undefined && value > spec.max)) {
        return { valid: false, code: 'INVALID_ARGUMENT' };
      }
      args.push(String(value));
    } else {
      if (typeof value !== 'boolean') return { valid: false, code: 'INVALID_ARGUMENT' };
      args.push(value ? 'true' : 'false');
    }
  }

  return {
    valid: true,
    executable: platformPath.normalize(profile.executable),
    workingDirectory: platformPath.normalize(requestedWorkingDirectory),
    args,
    shell: false,
    timeoutMs: profile.timeoutMs,
    maxOutputBytes: profile.maxOutputBytes
  };
}
