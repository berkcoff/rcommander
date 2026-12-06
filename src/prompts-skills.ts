import * as z from 'zod/v4';
import type { McpServer } from '@modelcontextprotocol/server';
import { runBoundedOperation, OperationTracker, type OperationContext } from './operations/context.js';
import { HostLifecycle } from './operations/host-lifecycle.js';
import { deleteManagedText, readManagedText, writeManagedTextAtomic } from './storage/managed-files.js';
import { StorageError } from './storage/contracts.js';

const MAX_PROMPTS = 256;
const MAX_SKILLS = 256;
const MAX_PROMPT_BYTES = 64 * 1024;
const MAX_SKILL_BYTES = 128 * 1024;
const ID_PATTERN = /^[a-z0-9][a-z0-9-]{0,47}$/;
const ADAPTERS = ['openai-responses', 'anthropic-messages', 'google-gemini', 'mcp'] as const;

export class PromptSkillError extends Error {
  constructor(readonly code: string) { super(code); this.name = 'PromptSkillError'; }
}
export interface CatalogEntry {
  id: string; name: string; description: string; enabled: boolean; tags: string[];
  createdAt: string; updatedAt: string; version: number;
}
interface PromptRecord extends CatalogEntry { content: string; }
interface SkillRecord extends CatalogEntry { content: string; }
interface Catalog { version: 1; entries: CatalogEntry[]; }

function validateId(id: string): void {
  if (!ID_PATTERN.test(id)) throw new PromptSkillError('PROMPT_SKILL_ID_INVALID');
}
function validateText(value: string, max: number, code: string): void {
  if (!value.trim() || Buffer.byteLength(value, 'utf8') > max || value.includes('\0')) throw new PromptSkillError(code);
}
function normalizeTags(tags: string[]): string[] {
  if (tags.length > 20) throw new PromptSkillError('PROMPT_SKILL_TAG_LIMIT');
  const normalized = [...new Set(tags.map((tag) => tag.trim().toLowerCase()))];
  if (normalized.some((tag) => !/^[a-z0-9][a-z0-9-]{0,31}$/.test(tag))) throw new PromptSkillError('PROMPT_SKILL_TAG_INVALID');
  return normalized;
}
function parseCatalog(raw: string | undefined, code: string, max: number): Catalog {
  if (raw === undefined) return { version: 1, entries: [] };
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw new PromptSkillError(code); }
  if (!value || typeof value !== 'object' || (value as any).version !== 1 || !Array.isArray((value as any).entries) || (value as any).entries.length > max) throw new PromptSkillError(code);
  const ids = new Set<string>();
  for (const entry of (value as any).entries) {
    if (!entry || typeof entry !== 'object' || typeof entry.id !== 'string' || !ID_PATTERN.test(entry.id) ||
        typeof entry.name !== 'string' || typeof entry.description !== 'string' || typeof entry.enabled !== 'boolean' ||
        !Array.isArray(entry.tags) || !entry.tags.every((tag: unknown) => typeof tag === 'string') ||
        typeof entry.createdAt !== 'string' || typeof entry.updatedAt !== 'string' ||
        !Number.isSafeInteger(entry.version) || entry.version < 1 || ids.has(entry.id)) throw new PromptSkillError(code);
    ids.add(entry.id);
  }
  return value as Catalog;
}
function publicEntry(entry: CatalogEntry): CatalogEntry { return structuredClone(entry); }
function makeSkillMarkdown(id: string, description: string, content: string): string {
  return '---\nname: ' + JSON.stringify(id) + '\ndescription: ' + JSON.stringify(description) + '\n---\n\n' + content;
}
function stripSkillFrontmatter(raw: string): string {
  const match = raw.match(/^---\r?\n[\s\S]*?\r?\n---\r?\n(?:\r?\n)?/);
  if (!match) throw new PromptSkillError('SKILL_FRONTMATTER_INVALID');
  return raw.slice(match[0].length);
}

export interface PromptSkillStorage {
  read(area: 'prompts' | 'skills', segments: readonly string[], maxBytes?: number): Promise<string | undefined>;
  write(area: 'prompts' | 'skills', segments: readonly string[], content: string, maxBytes?: number): Promise<void>;
  delete(area: 'prompts' | 'skills', segments: readonly string[]): Promise<boolean>;
}

export class GlobalPromptSkillStore {
  private queue: Promise<void> = Promise.resolve();
  constructor(private readonly io: PromptSkillStorage = {
    read: readManagedText, write: writeManagedTextAtomic, delete: deleteManagedText
  }) {}
  private async exclusive<T>(work: () => Promise<T>): Promise<T> {
    const previous = this.queue;
    let release!: () => void;
    this.queue = new Promise<void>((resolve) => { release = resolve; });
    await previous;
    try { return await work(); } finally { release(); }
  }
  private async readPromptCatalog(): Promise<Catalog> {
    return parseCatalog(await this.io.read('prompts', ['catalog.json'], 256 * 1024), 'PROMPT_CATALOG_INVALID', MAX_PROMPTS);
  }
  private async readSkillCatalog(): Promise<Catalog> {
    return parseCatalog(await this.io.read('skills', ['catalog.json'], 256 * 1024), 'SKILL_CATALOG_INVALID', MAX_SKILLS);
  }
  private async writeCatalog(area: 'prompts' | 'skills', catalog: Catalog): Promise<void> {
    await this.io.write(area, ['catalog.json'], JSON.stringify(catalog, null, 2), 256 * 1024);
  }

  async listPrompts(): Promise<{ prompts: CatalogEntry[] }> {
    return this.exclusive(async () => ({ prompts: (await this.readPromptCatalog()).entries.map(publicEntry) }));
  }
  async getPrompt(id: string): Promise<PromptRecord> {
    validateId(id);
    return this.exclusive(async () => {
      const entry = (await this.readPromptCatalog()).entries.find((item) => item.id === id);
      if (!entry) throw new PromptSkillError('PROMPT_NOT_FOUND');
      const raw = await this.io.read('prompts', ['items', id + '.json'], MAX_PROMPT_BYTES + 16 * 1024);
      if (!raw) throw new PromptSkillError('PROMPT_CONTENT_MISSING');
      let record: unknown;
      try { record = JSON.parse(raw); } catch { throw new PromptSkillError('PROMPT_CONTENT_INVALID'); }
      if (!record || typeof record !== 'object' || typeof (record as any).content !== 'string' || Buffer.byteLength((record as any).content, 'utf8') > MAX_PROMPT_BYTES) throw new PromptSkillError('PROMPT_CONTENT_INVALID');
      return { ...publicEntry(entry), content: (record as any).content };
    });
  }
  async createPrompt(input: { id: string; name: string; description: string; content: string; tags: string[] }): Promise<CatalogEntry> {
    validateId(input.id); validateText(input.name, 128, 'PROMPT_NAME_INVALID'); validateText(input.description, 1024, 'PROMPT_DESCRIPTION_INVALID'); validateText(input.content, MAX_PROMPT_BYTES, 'PROMPT_CONTENT_INVALID');
    const tags = normalizeTags(input.tags);
    return this.exclusive(async () => {
      const catalog = await this.readPromptCatalog();
      if (catalog.entries.some((item) => item.id === input.id)) throw new PromptSkillError('PROMPT_ALREADY_EXISTS');
      if (catalog.entries.length >= MAX_PROMPTS) throw new PromptSkillError('PROMPT_CATALOG_FULL');
      const now = new Date().toISOString();
      const entry: CatalogEntry = { id: input.id, name: input.name.trim(), description: input.description.trim(), enabled: false, tags, createdAt: now, updatedAt: now, version: 1 };
      await this.io.write('prompts', ['items', input.id + '.json'], JSON.stringify({ ...entry, content: input.content }, null, 2), MAX_PROMPT_BYTES + 16 * 1024);
      try { catalog.entries.push(entry); await this.writeCatalog('prompts', catalog); }
      catch (error) { await this.io.delete('prompts', ['items', input.id + '.json']).catch(() => undefined); throw error; }
      return publicEntry(entry);
    });
  }
  async updatePrompt(input: { id: string; name: string; description: string; content: string; tags: string[] }): Promise<CatalogEntry> {
    validateId(input.id); validateText(input.name, 128, 'PROMPT_NAME_INVALID'); validateText(input.description, 1024, 'PROMPT_DESCRIPTION_INVALID'); validateText(input.content, MAX_PROMPT_BYTES, 'PROMPT_CONTENT_INVALID');
    const tags = normalizeTags(input.tags);
    return this.exclusive(async () => {
      const catalog = await this.readPromptCatalog();
      const entry = catalog.entries.find((item) => item.id === input.id);
      if (!entry) throw new PromptSkillError('PROMPT_NOT_FOUND');
      const itemPath = ['items', input.id + '.json'];
      const previous = await this.io.read('prompts', itemPath, MAX_PROMPT_BYTES + 16 * 1024);
      if (previous === undefined) throw new PromptSkillError('PROMPT_CONTENT_MISSING');
      const updated: CatalogEntry = { ...entry, name: input.name.trim(), description: input.description.trim(), tags, updatedAt: new Date().toISOString(), version: entry.version + 1 };
      await this.io.write('prompts', itemPath, JSON.stringify({ ...updated, content: input.content }, null, 2), MAX_PROMPT_BYTES + 16 * 1024);
      try { Object.assign(entry, updated); await this.writeCatalog('prompts', catalog); }
      catch (error) { await this.io.write('prompts', itemPath, previous, MAX_PROMPT_BYTES + 16 * 1024).catch(() => undefined); throw error; }
      return publicEntry(entry);
    });
  }
  async setPromptEnabled(id: string, enabled: boolean): Promise<CatalogEntry> {
    validateId(id);
    return this.exclusive(async () => {
      const catalog = await this.readPromptCatalog();
      const entry = catalog.entries.find((item) => item.id === id);
      if (!entry) throw new PromptSkillError('PROMPT_NOT_FOUND');
      const itemPath = ['items', id + '.json'];
      const raw = await this.io.read('prompts', itemPath, MAX_PROMPT_BYTES + 16 * 1024);
      if (!raw) throw new PromptSkillError('PROMPT_CONTENT_MISSING');
      let record: any; try { record = JSON.parse(raw); } catch { throw new PromptSkillError('PROMPT_CONTENT_INVALID'); }
      const updated: CatalogEntry = { ...entry, enabled, updatedAt: new Date().toISOString(), version: entry.version + 1 };
      await this.io.write('prompts', itemPath, JSON.stringify({ ...updated, content: record.content }, null, 2), MAX_PROMPT_BYTES + 16 * 1024);
      try { Object.assign(entry, updated); await this.writeCatalog('prompts', catalog); }
      catch (error) { await this.io.write('prompts', itemPath, raw, MAX_PROMPT_BYTES + 16 * 1024).catch(() => undefined); throw error; }
      return publicEntry(entry);
    });
  }
  async deletePrompt(id: string): Promise<{ id: string; deleted: boolean }> {
    validateId(id);
    return this.exclusive(async () => {
      const catalog = await this.readPromptCatalog();
      const index = catalog.entries.findIndex((item) => item.id === id);
      if (index < 0) return { id, deleted: false };
      const itemPath = ['items', id + '.json'];
      const previous = await this.io.read('prompts', itemPath, MAX_PROMPT_BYTES + 16 * 1024);
      if (previous === undefined) throw new PromptSkillError('PROMPT_CONTENT_MISSING');
      await this.io.delete('prompts', itemPath);
      catalog.entries.splice(index, 1);
      try { await this.writeCatalog('prompts', catalog); }
      catch (error) { await this.io.write('prompts', itemPath, previous, MAX_PROMPT_BYTES + 16 * 1024).catch(() => undefined); throw error; }
      return { id, deleted: true };
    });
  }

  async listSkills(): Promise<{ skills: CatalogEntry[] }> {
    return this.exclusive(async () => ({ skills: (await this.readSkillCatalog()).entries.map(publicEntry) }));
  }
  async getSkill(id: string): Promise<SkillRecord> {
    validateId(id);
    return this.exclusive(async () => {
      const entry = (await this.readSkillCatalog()).entries.find((item) => item.id === id);
      if (!entry) throw new PromptSkillError('SKILL_NOT_FOUND');
      const raw = await this.io.read('skills', ['items', id, 'SKILL.md'], MAX_SKILL_BYTES);
      if (raw === undefined) throw new PromptSkillError('SKILL_CONTENT_MISSING');
      return { ...publicEntry(entry), content: stripSkillFrontmatter(raw) };
    });
  }
  async createSkill(input: { id: string; name: string; description: string; content: string; tags: string[] }): Promise<CatalogEntry> {
    validateId(input.id); validateText(input.name, 128, 'SKILL_NAME_INVALID'); validateText(input.description, 1024, 'SKILL_DESCRIPTION_INVALID'); validateText(input.content, MAX_SKILL_BYTES - 4096, 'SKILL_CONTENT_INVALID');
    const tags = normalizeTags(input.tags);
    return this.exclusive(async () => {
      const catalog = await this.readSkillCatalog();
      if (catalog.entries.some((item) => item.id === input.id)) throw new PromptSkillError('SKILL_ALREADY_EXISTS');
      if (catalog.entries.length >= MAX_SKILLS) throw new PromptSkillError('SKILL_CATALOG_FULL');
      const now = new Date().toISOString();
      const entry: CatalogEntry = { id: input.id, name: input.name.trim(), description: input.description.trim(), enabled: false, tags, createdAt: now, updatedAt: now, version: 1 };
      await this.io.write('skills', ['items', input.id, 'manifest.json'], JSON.stringify(entry, null, 2), 16 * 1024);
      try {
        await this.io.write('skills', ['items', input.id, 'SKILL.md'], makeSkillMarkdown(input.id, entry.description, input.content), MAX_SKILL_BYTES);
        catalog.entries.push(entry); await this.writeCatalog('skills', catalog);
      } catch (error) {
        await this.io.delete('skills', ['items', input.id, 'manifest.json']).catch(() => undefined);
        await this.io.delete('skills', ['items', input.id, 'SKILL.md']).catch(() => undefined);
        throw error;
      }
      return publicEntry(entry);
    });
  }
  async updateSkill(input: { id: string; name: string; description: string; content: string; tags: string[] }): Promise<CatalogEntry> {
    validateId(input.id); validateText(input.name, 128, 'SKILL_NAME_INVALID'); validateText(input.description, 1024, 'SKILL_DESCRIPTION_INVALID'); validateText(input.content, MAX_SKILL_BYTES - 4096, 'SKILL_CONTENT_INVALID');
    const tags = normalizeTags(input.tags);
    return this.exclusive(async () => {
      const catalog = await this.readSkillCatalog();
      const entry = catalog.entries.find((item) => item.id === input.id);
      if (!entry) throw new PromptSkillError('SKILL_NOT_FOUND');
      const manifestPath = ['items', input.id, 'manifest.json'];
      const skillPath = ['items', input.id, 'SKILL.md'];
      const previousManifest = await this.io.read('skills', manifestPath, 16 * 1024);
      const previousSkill = await this.io.read('skills', skillPath, MAX_SKILL_BYTES);
      if (previousManifest === undefined || previousSkill === undefined) throw new PromptSkillError('SKILL_CONTENT_MISSING');
      const updated: CatalogEntry = { ...entry, name: input.name.trim(), description: input.description.trim(), tags, updatedAt: new Date().toISOString(), version: entry.version + 1 };
      await this.io.write('skills', manifestPath, JSON.stringify(updated, null, 2), 16 * 1024);
      try {
        await this.io.write('skills', skillPath, makeSkillMarkdown(input.id, updated.description, input.content), MAX_SKILL_BYTES);
        Object.assign(entry, updated); await this.writeCatalog('skills', catalog);
      } catch (error) {
        await this.io.write('skills', manifestPath, previousManifest, 16 * 1024).catch(() => undefined);
        await this.io.write('skills', skillPath, previousSkill, MAX_SKILL_BYTES).catch(() => undefined);
        throw error;
      }
      return publicEntry(entry);
    });
  }
  async setSkillEnabled(id: string, enabled: boolean): Promise<CatalogEntry> {
    validateId(id);
    return this.exclusive(async () => {
      const catalog = await this.readSkillCatalog();
      const entry = catalog.entries.find((item) => item.id === id);
      if (!entry) throw new PromptSkillError('SKILL_NOT_FOUND');
      const manifestPath = ['items', id, 'manifest.json'];
      const previous = await this.io.read('skills', manifestPath, 16 * 1024);
      if (previous === undefined) throw new PromptSkillError('SKILL_CONTENT_MISSING');
      const updated: CatalogEntry = { ...entry, enabled, updatedAt: new Date().toISOString(), version: entry.version + 1 };
      await this.io.write('skills', manifestPath, JSON.stringify(updated, null, 2), 16 * 1024);
      try { Object.assign(entry, updated); await this.writeCatalog('skills', catalog); }
      catch (error) { await this.io.write('skills', manifestPath, previous, 16 * 1024).catch(() => undefined); throw error; }
      return publicEntry(entry);
    });
  }
  async deleteSkill(id: string): Promise<{ id: string; deleted: boolean }> {
    validateId(id);
    return this.exclusive(async () => {
      const catalog = await this.readSkillCatalog();
      const index = catalog.entries.findIndex((item) => item.id === id);
      if (index < 0) return { id, deleted: false };
      const skillPath = ['items', id, 'SKILL.md'];
      const manifestPath = ['items', id, 'manifest.json'];
      const previousSkill = await this.io.read('skills', skillPath, MAX_SKILL_BYTES);
      const previousManifest = await this.io.read('skills', manifestPath, 16 * 1024);
      if (previousSkill === undefined || previousManifest === undefined) throw new PromptSkillError('SKILL_CONTENT_MISSING');
      await this.io.delete('skills', skillPath);
      await this.io.delete('skills', manifestPath);
      catalog.entries.splice(index, 1);
      try { await this.writeCatalog('skills', catalog); }
      catch (error) {
        await this.io.write('skills', skillPath, previousSkill, MAX_SKILL_BYTES).catch(() => undefined);
        await this.io.write('skills', manifestPath, previousManifest, 16 * 1024).catch(() => undefined);
        throw error;
      }
      return { id, deleted: true };
    });
  }

  async render(adapter: typeof ADAPTERS[number], promptIds: string[], skillIds: string[]): Promise<unknown> {
    const [prompts, skills] = await Promise.all([this.listPrompts(), this.listSkills()]);
    const selectedPrompts = prompts.prompts.filter((item) => item.enabled && (promptIds.length === 0 || promptIds.includes(item.id)));
    const selectedSkills = skills.skills.filter((item) => item.enabled && (skillIds.length === 0 || skillIds.includes(item.id)));
    const promptRecords = await Promise.all(selectedPrompts.map((item) => this.getPrompt(item.id)));
    const skillRecords = await Promise.all(selectedSkills.map((item) => this.getSkill(item.id)));
    const sections = [
      ...promptRecords.map((item) => '# ' + item.name + '\n' + item.description + '\n\n' + item.content),
      ...skillRecords.map((item) => '# Skill: ' + item.name + '\n' + item.description + '\n\n' + item.content)
    ];
    const instructions = sections.join('\n\n---\n\n');
    const sources = [
      ...promptRecords.map((item) => ({ kind: 'prompt', id: item.id, version: item.version })),
      ...skillRecords.map((item) => ({ kind: 'skill', id: item.id, version: item.version }))
    ];
    if (adapter === 'openai-responses') return { adapter, instructions, sources };
    if (adapter === 'anthropic-messages') return { adapter, system: instructions, sources };
    if (adapter === 'google-gemini') return { adapter, systemInstruction: { parts: [{ text: instructions }] }, sources };
    return {
      adapter: 'mcp',
      resources: [
        ...promptRecords.map((item) => ({ uri: 'zone://prompts/' + item.id, name: item.name, description: item.description, mimeType: 'text/markdown', text: item.content })),
        ...skillRecords.map((item) => ({ uri: 'zone://skills/' + item.id, name: item.name, description: item.description, mimeType: 'text/markdown', text: item.content }))
      ],
      sources
    };
  }
}

export function registerGlobalPromptSkillTools(server: McpServer, lifecycle?: HostLifecycle, tracker?: OperationTracker): void {
  const store = new GlobalPromptSkillStore();
  const register = (name: string, description: string, schema: z.ZodType, handler: (args: any, operation: OperationContext) => Promise<unknown>, timeoutMs = 20_000) => {
    server.registerTool(name, { description, inputSchema: schema }, async (args: any, request) => {
      let release: (() => void) | undefined;
      try {
        release = lifecycle?.beginOperation();
        const result = await runBoundedOperation((operation) => { operation.throwIfAborted(); return handler(args, operation); }, {
          timeoutMs, requestSignal: request.mcpReq.signal,
          ...(lifecycle === undefined ? {} : { shutdownSignal: lifecycle.signal }),
          ...(tracker === undefined ? {} : { tracker }),
          ...(release === undefined ? {} : { onSettled: release })
        });
        return { content: [{ type: 'text' as const, text: JSON.stringify(result) }] };
      } catch (error) {
        const code = error instanceof PromptSkillError ? error.code : error instanceof StorageError ? error.code : error instanceof Error && error.name === 'HostShuttingDownError' ? 'HOST_SHUTTING_DOWN' : 'PROMPT_SKILL_OPERATION_FAILED';
        return { isError: true, content: [{ type: 'text' as const, text: code }] };
      }
    });
  };
  const metadataSchema = {
    id: z.string().regex(ID_PATTERN), name: z.string().min(1).max(128), description: z.string().min(1).max(1024),
    content: z.string().min(1), tags: z.array(z.string().max(32)).max(20).default([])
  };
  register('prompt_list', 'List global prompt metadata and enabled state.', z.object({}).strict(), () => store.listPrompts(), 30_000);
  register('prompt_get', 'Read one global prompt and its Markdown content.', z.object({ id: z.string().regex(ID_PATTERN) }).strict(), (a) => store.getPrompt(a.id), 30_000);
  register('prompt_create', 'Create a disabled-by-default global prompt in protected user storage.', z.object(metadataSchema).strict(), (a) => store.createPrompt(a), 60_000);
  register('prompt_update', 'Update global prompt metadata and Markdown content.', z.object(metadataSchema).strict(), (a) => store.updatePrompt(a), 60_000);
  register('prompt_set_enabled', 'Enable or disable one global prompt.', z.object({ id: z.string().regex(ID_PATTERN), enabled: z.boolean() }).strict(), (a) => store.setPromptEnabled(a.id, a.enabled), 60_000);
  register('prompt_delete', 'Delete one global prompt and its content file.', z.object({ id: z.string().regex(ID_PATTERN) }).strict(), (a) => store.deletePrompt(a.id), 60_000);
  register('skill_list', 'List global Skills metadata and enabled state.', z.object({}).strict(), () => store.listSkills(), 30_000);
  register('skill_get', 'Read one global Skill and its SKILL.md body.', z.object({ id: z.string().regex(ID_PATTERN) }).strict(), (a) => store.getSkill(a.id), 30_000);
  register('skill_create', 'Create a disabled-by-default Skill with SKILL.md frontmatter.', z.object(metadataSchema).strict(), (a) => store.createSkill(a), 60_000);
  register('skill_update', 'Update Skill metadata and SKILL.md content.', z.object(metadataSchema).strict(), (a) => store.updateSkill(a), 60_000);
  register('skill_set_enabled', 'Enable or disable one global Skill.', z.object({ id: z.string().regex(ID_PATTERN), enabled: z.boolean() }).strict(), (a) => store.setSkillEnabled(a.id, a.enabled), 60_000);
  register('skill_delete', 'Delete one Skill, its manifest and SKILL.md.', z.object({ id: z.string().regex(ID_PATTERN) }).strict(), (a) => store.deleteSkill(a.id), 60_000);
  register('ai_context_adapter_list', 'List supported prompt and Skill output adapters. No client configuration is imported or exported.', z.object({}).strict(), async () => ({ adapters: ADAPTERS }));
  register('ai_context_render', 'Render enabled global prompts and Skills for OpenAI Responses, Anthropic Messages, Google Gemini or generic MCP consumers. Cursor configuration import/export is not supported.', z.object({ adapter: z.enum(ADAPTERS), promptIds: z.array(z.string().regex(ID_PATTERN)).max(MAX_PROMPTS).default([]), skillIds: z.array(z.string().regex(ID_PATTERN)).max(MAX_SKILLS).default([]) }).strict(), (a) => store.render(a.adapter, a.promptIds, a.skillIds), 60_000);
}
