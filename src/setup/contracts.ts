import * as z from 'zod/v4';

export interface SetupPromptPort { ask(question: string): Promise<string>; }
export type SetupResult =
  | { state: 'COMPLETED'; root: string; createdConfig: boolean }
  | { state: 'CANCELLED'; root: string }
  | { state: 'ALREADY_CONFIGURED'; root: string };

export class SetupError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'SetupError';
  }
}
