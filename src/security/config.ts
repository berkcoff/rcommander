import { readFile } from 'node:fs/promises';
import path from 'node:path';
import * as z from 'zod/v4';

const absolutePlatformPath = z.string().min(1).refine((value) => {
  if (process.platform === 'win32') {
    if (!path.win32.isAbsolute(value) || /^\\/.test(value) || value.indexOf(':', 2) !== -1) return false;
    const segments = value.split(/[\\/]+/);
    const reserved = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i;
    return !segments.some((segment) => segment === '..' || reserved.test(segment) || /[. ]$/.test(segment));
  }
  return path.posix.isAbsolute(value) && !value.startsWith('//') && !value.includes('\0') &&
    !value.split('/').some((segment) => segment === '..');
}, 'Expected a safe local absolute path for the current platform');

const relativeAuditDirectory = z.string().min(1).max(1024).refine((value) => {
  if (path.win32.isAbsolute(value) || path.posix.isAbsolute(value) || value.includes(':') || value.includes('\0')) return false;
  return !value.split(/[\\/]+/).some((segment) => segment === '..');
}, 'Audit directory must remain a relative path inside the project');

export const CapabilitySchema = z.enum(['filesystem', 'commands', 'secrets', 'processes', 'desktop', 'git']);
export const ActionSchema = z.enum([
  'list', 'search', 'read', 'create', 'write', 'move', 'delete',
  'execute', 'inspect', 'terminate', 'interact', 'use-secret'
]);
export const PathOperationSchema = z.enum(['list', 'search', 'read', 'create', 'write', 'move', 'delete']);

const ArgumentSpecSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('string'),
    required: z.boolean(),
    maxLength: z.number().int().min(1).max(4096).optional(),
    allowedValues: z.array(z.string().max(4096)).min(1).max(100)
  }).strict(),
  z.object({
    kind: z.literal('integer'),
    required: z.boolean(),
    min: z.number().int().optional(),
    max: z.number().int().optional()
  }).strict().superRefine((spec, context) => {
    if (spec.min !== undefined && spec.max !== undefined && spec.min > spec.max) {
      context.addIssue({ code: 'custom', message: 'Integer argument min must not exceed max.' });
    }
  }),
  z.object({
    kind: z.literal('boolean'),
    required: z.boolean()
  }).strict()
]);

const CapabilityProfileSchema = z.object({
  id: z.string().min(1).max(64).regex(/^[a-zA-Z0-9._-]+$/),
  capability: CapabilitySchema,
  enabled: z.boolean(),
  principals: z.array(z.string().min(1).max(128)).max(100),
  actions: z.array(ActionSchema).max(32),
  pathRuleIds: z.array(z.string().min(1).max(64)).max(100),
  commandProfileIds: z.array(z.string().min(1).max(64)).max(100)
}).strict();

const PathRuleSchema = z.object({
  id: z.string().min(1).max(64).regex(/^[a-zA-Z0-9._-]+$/),
  root: absolutePlatformPath,
  operations: z.array(PathOperationSchema).min(1).max(7)
}).strict();

const CommandProfileSchema = z.object({
  id: z.string().min(1).max(64).regex(/^[a-zA-Z0-9._-]+$/),
  executable: absolutePlatformPath,
  workingDirectory: absolutePlatformPath,
  shell: z.literal(false),
  arguments: z.record(z.string().min(1).max(64), ArgumentSpecSchema),
  timeoutMs: z.number().int().min(100).max(300000),
  maxOutputBytes: z.number().int().min(1024).max(10485760)
}).strict();

export const RCommanderConfigSchema = z.object({
  schemaVersion: z.literal(1),
  server: z.object({
    name: z.string().min(1).max(64),
    transport: z.enum(['stdio', 'http']),
    http: z.object({
      host: z.literal('127.0.0.1'),
      port: z.number().int().min(0).max(65535)
    }).strict()
  }).strict(),
  policy: z.object({
    defaultDecision: z.literal('deny'),
    profiles: z.array(CapabilityProfileSchema).max(100),
    pathRules: z.array(PathRuleSchema).max(100),
    commandProfiles: z.array(CommandProfileSchema).max(100),
    secretAccess: z.object({
      enabled: z.literal(false),
      approvalTtlSeconds: z.number().int().min(1).max(300)
    }).strict()
  }).strict(),
  limits: z.object({
    maxConcurrentTasks: z.number().int().min(1).max(32),
    maxSearchResults: z.number().int().min(1).max(10000),
    maxReadBytes: z.number().int().min(1).max(10485760),
    maxTaskOutputBytes: z.number().int().min(1024).max(10485760)
  }).strict(),
  audit: z.object({
    enabled: z.literal(true),
    directory: relativeAuditDirectory,
    redactSecrets: z.literal(true)
  }).strict()
}).strict().superRefine((config, context) => {
  const unique = (values: string[], label: string) => {
    const seen = new Set<string>();
    for (const value of values) {
      if (seen.has(value)) {
        context.addIssue({ code: 'custom', message: `Duplicate ${label}: ${value}` });
      }
      seen.add(value);
    }
  };

  unique(config.policy.profiles.map((item) => item.id), 'profile id');
  unique(config.policy.pathRules.map((item) => item.id), 'path rule id');
  unique(config.policy.commandProfiles.map((item) => item.id), 'command profile id');

  const pathRuleIds = new Set(config.policy.pathRules.map((item) => item.id));
  const commandProfileIds = new Set(config.policy.commandProfiles.map((item) => item.id));

  for (const profile of config.policy.profiles) {
    for (const id of profile.pathRuleIds) {
      if (!pathRuleIds.has(id)) {
        context.addIssue({ code: 'custom', message: `Profile ${profile.id} references unknown path rule ${id}` });
      }
    }
    for (const id of profile.commandProfileIds) {
      if (!commandProfileIds.has(id)) {
        context.addIssue({ code: 'custom', message: `Profile ${profile.id} references unknown command profile ${id}` });
      }
    }
    if (profile.capability !== 'filesystem' && profile.pathRuleIds.length > 0) {
      context.addIssue({ code: 'custom', message: `Non-filesystem profile ${profile.id} cannot reference path rules` });
    }
    if (profile.capability !== 'commands' && profile.commandProfileIds.length > 0) {
      context.addIssue({ code: 'custom', message: `Non-command profile ${profile.id} cannot reference command profiles` });
    }
  }
});

export type RCommanderConfig = z.infer<typeof RCommanderConfigSchema>;
export type Capability = z.infer<typeof CapabilitySchema>;
export type Action = z.infer<typeof ActionSchema>;
export type PathOperation = z.infer<typeof PathOperationSchema>;
export type PathRule = RCommanderConfig['policy']['pathRules'][number];
export type CommandProfile = RCommanderConfig['policy']['commandProfiles'][number];
export type CapabilityProfile = RCommanderConfig['policy']['profiles'][number];
export type CommandArgumentSpec = z.infer<typeof ArgumentSpecSchema>;

export type ConfigLoadResult =
  | { ok: true; config: RCommanderConfig }
  | { ok: false; reason: 'missing' | 'unreadable' | 'invalid'; issues: string[] };

export function parseRCommanderConfig(input: unknown): ConfigLoadResult {
  const parsed = RCommanderConfigSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      reason: 'invalid',
      issues: parsed.error.issues.map((issue) => `${issue.path.join('.') || 'config'}: ${issue.message}`)
    };
  }
  return { ok: true, config: parsed.data };
}

export async function loadRCommanderConfig(filePath: string): Promise<ConfigLoadResult> {
  let contents: string;
  try {
    contents = await readFile(filePath, 'utf8');
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    return {
      ok: false,
      reason: code === 'ENOENT' ? 'missing' : 'unreadable',
      issues: ['Configuration could not be read; all capabilities remain denied.']
    };
  }

  try {
    return parseRCommanderConfig(JSON.parse(contents) as unknown);
  } catch {
    return { ok: false, reason: 'invalid', issues: ['Configuration is not valid JSON; all capabilities remain denied.'] };
  }
}
