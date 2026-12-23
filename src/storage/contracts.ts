import * as z from 'zod/v4';

export const JOURNAL_VERSION = 1 as const;
export const JOURNAL_MAX_BYTES = 64 * 1024;
export const MANAGED_STORAGE_DIRECTORIES = ['config', 'components', 'state', 'logs', 'cache', 'prompts', 'skills'] as const;

const StepIdSchema = z.enum([
  'PREFLIGHT',
  'USER_DATA_READY',
  'CONFIG_READY',
  'HOST_READY',
  'TUNNEL_READY',
  'IDENTITY_READY',
  'OWNER_ACTIVATION_READY'
]);
const StepRecordSchema = z.object({
  state: z.enum(['PENDING', 'COMPLETED', 'BLOCKED']),
  verifiedAt: z.string().datetime({ offset: true }).optional()
}).strict();

export const SetupJournalSchema = z.object({
  journalVersion: z.literal(JOURNAL_VERSION),
  installationId: z.string().uuid(),
  runId: z.string().uuid(),
  updatedAt: z.string().datetime({ offset: true }),
  currentStep: StepIdSchema,
  steps: z.partialRecord(StepIdSchema, StepRecordSchema)
}).strict().superRefine((journal, context) => {
  const current = journal.steps[journal.currentStep];
  if (current === undefined) {
    context.addIssue({ code: 'custom', path: ['steps', journal.currentStep], message: 'Current step must have a checkpoint.' });
  }
  for (const [step, record] of Object.entries(journal.steps)) {
    if (record.state === 'COMPLETED' && record.verifiedAt === undefined) {
      context.addIssue({ code: 'custom', path: ['steps', step, 'verifiedAt'], message: 'Completed steps require a verification timestamp.' });
    }
    if (record.state !== 'COMPLETED' && record.verifiedAt !== undefined) {
      context.addIssue({ code: 'custom', path: ['steps', step, 'verifiedAt'], message: 'Only completed steps may carry a verification timestamp.' });
    }
  }
});

export type SetupJournal = z.infer<typeof SetupJournalSchema>;
export type JournalLoadResult =
  | { state: 'MISSING' }
  | { state: 'VALID'; journal: SetupJournal }
  | { state: 'INVALID'; reason: 'SCHEMA' | 'JSON' | 'TOO_LARGE' | 'UNSAFE_FILE' | 'UNREADABLE' };

export interface UserDataLocation {
  root: string;
  localAppData: string;
  userSid: string;
  userProfile?: string;
  /** Runtime-selected platform identity; absent on legacy Windows fixture objects. */
  platform?: 'windows' | 'linux';
  uid?: number;
  gid?: number;
  xdgPaths?: { config: string; data: string; state: string; cache: string; runtime?: string };
}

export type StorageStatus =
  | { state: 'NOT_CONFIGURED'; root: string; detail: string }
  | { state: 'READY'; root: string; installationId: string; updatedAt: string }
  | { state: 'BLOCKED'; root?: string; detail: string };

export class StorageError extends Error {
  constructor(public readonly code: string, message: string) {
    super(message);
    this.name = 'StorageError';
  }
}