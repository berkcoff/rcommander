import { createInterface } from 'node:readline/promises';
import type { Interface } from 'node:readline/promises';
import type { SetupPromptPort } from './contracts.js';

export function createTerminalSetupPrompts(): { prompts: SetupPromptPort; close: () => void } {
  const terminal: Interface = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  return {
    prompts: { ask: async (question) => terminal.question(question + '\n> ') },
    close: () => terminal.close()
  };
}