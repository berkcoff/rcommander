export function createWatchdogDaemonEnvironment(source: NodeJS.ProcessEnv = process.env): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = {};
  for (const key of ['PATH', 'SystemRoot', 'WINDIR', 'USERPROFILE', 'HOMEDRIVE', 'HOMEPATH', 'TEMP', 'TMP', 'HOME', 'ProgramFiles', 'PATHEXT']) {
    const value = source[key];
    if (value !== undefined) environment[key] = value;
  }
  return environment;
}
