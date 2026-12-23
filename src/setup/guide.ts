import { execFile } from 'node:child_process';
import { access, lstat, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import type { UserDataLocation } from '../storage/contracts.js';

const execFileAsync = promisify(execFile);
const GUIDE_PATH = fileURLToPath(new URL('../../docs/setup/index.html', import.meta.url));
const MARKER_NAME = 'first-run-guide-shown.json';
const MARKER_CONTENT = JSON.stringify({ schemaVersion: 1, guide: 'setup', shown: true }) + '\n';

export type GuideOpener = (guidePath: string) => Promise<void>;

export async function openUserGuide(opener: GuideOpener = openWithDefaultBrowser): Promise<string> {
  await access(GUIDE_PATH);
  await opener(GUIDE_PATH);
  return GUIDE_PATH;
}

export async function openWithDefaultBrowser(guidePath: string): Promise<void> {
  const command = process.platform === 'win32' ? 'rundll32.exe'
    : process.platform === 'darwin' ? 'open'
    : 'xdg-open';
  const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler', guidePath] : [guidePath];
  await execFileAsync(command, args, { windowsHide: true, timeout: 10_000 });
}

/**
 * Opens the bundled local guide once, on the first production start.
 * The marker is stored only inside the already ACL-protected RCommander state
 * directory. If storage is not initialized yet, the guide still opens but no
 * marker is written, so it can be shown again on the next attempt.
 */
export async function openFirstRunGuide(
  location: UserDataLocation,
  opener: GuideOpener = openWithDefaultBrowser
): Promise<{ opened: boolean; remembered: boolean; guidePath: string }> {
  const stateDirectory = path.join(location.root, 'state');
  let directoryInfo;
  try { directoryInfo = await lstat(stateDirectory); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      const guidePath = await openUserGuide(opener);
      return { opened: true, remembered: false, guidePath };
    }
    throw error;
  }
  if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink()) {
    throw new Error('RCommander state directory is not a regular directory.');
  }

  const markerPath = path.join(stateDirectory, MARKER_NAME);
  try {
    const markerInfo = await lstat(markerPath);
    if (!markerInfo.isFile() || markerInfo.isSymbolicLink()) {
      throw new Error('First-run guide marker is not a regular file.');
    }
    const contents = await readFile(markerPath, 'utf8');
    if (contents !== MARKER_CONTENT) throw new Error('First-run guide marker is invalid; it was preserved.');
    return { opened: false, remembered: true, guidePath: GUIDE_PATH };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
  }

  const guidePath = await openUserGuide(opener);
  try {
    await writeFile(markerPath, MARKER_CONTENT, { encoding: 'utf8', flag: 'wx', mode: 0o600 });
    return { opened: true, remembered: true, guidePath };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'EEXIST') {
      return { opened: true, remembered: true, guidePath };
    }
    // Browser launch succeeded; do not make production startup depend on a
    // best-effort onboarding marker write.
    return { opened: true, remembered: false, guidePath };
  }
}
