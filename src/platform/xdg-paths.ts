import path from 'node:path';

export interface XdgPaths {
  readonly config: string;
  readonly data: string;
  readonly state: string;
  readonly cache: string;
  readonly runtime?: string;
}

function absoluteOverride(env: NodeJS.ProcessEnv, name: string): string | undefined {
  const value = env[name];
  if (!value || !path.posix.isAbsolute(value)) return undefined;
  return path.posix.normalize(value);
}

/**
 * Resolves application-specific XDG paths without creating directories.
 * Filesystem ownership, mode and symlink verification belongs to ProtectedStorage.
 * Invalid relative XDG overrides are ignored as required by the XDG specification.
 */
export function resolveXdgPaths(
  homeDirectory: string,
  env: NodeJS.ProcessEnv = process.env
): XdgPaths {
  if (!path.posix.isAbsolute(homeDirectory)) {
    throw new TypeError('The Linux home directory must be absolute.');
  }

  const home = path.posix.normalize(homeDirectory);
  const configBase = absoluteOverride(env, 'XDG_CONFIG_HOME') ?? path.posix.join(home, '.config');
  const dataBase = absoluteOverride(env, 'XDG_DATA_HOME') ?? path.posix.join(home, '.local', 'share');
  const stateBase = absoluteOverride(env, 'XDG_STATE_HOME') ?? path.posix.join(home, '.local', 'state');
  const cacheBase = absoluteOverride(env, 'XDG_CACHE_HOME') ?? path.posix.join(home, '.cache');
  const runtimeBase = absoluteOverride(env, 'XDG_RUNTIME_DIR');

  return {
    config: path.posix.join(configBase, 'rcommander'),
    data: path.posix.join(dataBase, 'rcommander'),
    state: path.posix.join(stateBase, 'rcommander'),
    cache: path.posix.join(cacheBase, 'rcommander'),
    ...(runtimeBase ? { runtime: path.posix.join(runtimeBase, 'rcommander') } : {})
  };
}
