import { describe, expect, it } from 'vitest';
import { GlobalPromptSkillStore, type PromptSkillStorage } from '../src/prompts-skills.js';

function createMemoryStore() {
  const files = new Map<string, string>();
  const io: PromptSkillStorage = {
    async read(area, segments) { return files.get(area + '/' + segments.join('/')); },
    async write(area, segments, content) { files.set(area + '/' + segments.join('/'), content); },
    async delete(area, segments) { return files.delete(area + '/' + segments.join('/')); }
  };
  return { store: new GlobalPromptSkillStore(io), files };
}

describe('Global Prompts & Skills', () => {
  it('creates prompts disabled by default, versions updates, toggles and deletes safely', async () => {
    const { store } = createMemoryStore();
    const created = await store.createPrompt({ id: 'release-notes', name: 'Release notes', description: 'Release note style', content: 'Write concise release notes.', tags: ['writing', 'writing'] });
    expect(created).toMatchObject({ id: 'release-notes', enabled: false, version: 1, tags: ['writing'] });
    await expect(store.getPrompt('../bad')).rejects.toMatchObject({ code: 'PROMPT_SKILL_ID_INVALID' });
    await expect(store.getPrompt('release-notes')).resolves.toMatchObject({ content: 'Write concise release notes.' });
    await expect(store.render('openai-responses', [], [])).resolves.toMatchObject({ instructions: '', sources: [] });
    const enabled = await store.setPromptEnabled('release-notes', true);
    expect(enabled).toMatchObject({ enabled: true, version: 2 });
    await expect(store.render('openai-responses', [], [])).resolves.toMatchObject({
      adapter: 'openai-responses', instructions: expect.stringContaining('Write concise release notes.'),
      sources: [{ kind: 'prompt', id: 'release-notes', version: 2 }]
    });
    const updated = await store.updatePrompt({ id: 'release-notes', name: 'Release summary', description: 'Updated style', content: 'Use factual bullet points.', tags: ['release'] });
    expect(updated).toMatchObject({ enabled: true, version: 3, name: 'Release summary' });
    await expect(store.getPrompt('release-notes')).resolves.toMatchObject({ content: 'Use factual bullet points.' });
    await expect(store.deletePrompt('release-notes')).resolves.toEqual({ id: 'release-notes', deleted: true });
    await expect(store.listPrompts()).resolves.toEqual({ prompts: [] });
  });

  it('writes standards-style SKILL.md frontmatter and returns body without metadata', async () => {
    const { store, files } = createMemoryStore();
    const entry = await store.createSkill({
      id: 'typescript-review', name: 'TypeScript review', description: 'Review TypeScript changes.',
      content: 'Inspect types, error paths and tests.', tags: ['engineering']
    });
    expect(entry.enabled).toBe(false);
    const markdown = files.get('skills/items/typescript-review/SKILL.md') ?? '';
    expect(markdown).toContain('name: "typescript-review"');
    expect(markdown).toContain('description: "Review TypeScript changes."');
    await expect(store.getSkill('typescript-review')).resolves.toMatchObject({ content: 'Inspect types, error paths and tests.' });
    await store.setSkillEnabled('typescript-review', true);
    await expect(store.render('anthropic-messages', [], [])).resolves.toMatchObject({
      adapter: 'anthropic-messages', system: expect.stringContaining('Inspect types, error paths and tests.')
    });
    await expect(store.render('google-gemini', [], [])).resolves.toMatchObject({
      adapter: 'google-gemini', systemInstruction: { parts: [{ text: expect.stringContaining('Inspect types, error paths and tests.') }] }
    });
    await expect(store.render('mcp', [], [])).resolves.toMatchObject({
      adapter: 'mcp', resources: [expect.objectContaining({ uri: 'zone://skills/typescript-review', mimeType: 'text/markdown' })]
    });
    await expect(store.deleteSkill('typescript-review')).resolves.toEqual({ id: 'typescript-review', deleted: true });
    await expect(store.listSkills()).resolves.toEqual({ skills: [] });
  });

  it('excludes disabled items and honours explicit ID selection in client adapters', async () => {
    const { store } = createMemoryStore();
    await store.createPrompt({ id: 'one', name: 'One', description: 'First', content: 'FIRST', tags: [] });
    await store.createPrompt({ id: 'two', name: 'Two', description: 'Second', content: 'SECOND', tags: [] });
    await store.setPromptEnabled('one', true);
    await store.setPromptEnabled('two', true);
    await expect(store.render('openai-responses', ['two'], [])).resolves.toMatchObject({
      instructions: expect.stringContaining('SECOND')
    });
    const rendered = await store.render('openai-responses', ['two'], []) as { instructions: string };
    expect(rendered.instructions).not.toContain('FIRST');
    await store.setPromptEnabled('two', false);
    await store.setPromptEnabled('one', false);
    await expect(store.render('openai-responses', [], [])).resolves.toMatchObject({ instructions: '' });
  });

  it('rolls back item files when the catalog commit fails', async () => {
    const files = new Map<string, string>();
    let failCatalog = false;
    const io: PromptSkillStorage = {
      async read(area, segments) { return files.get(area + '/' + segments.join('/')); },
      async write(area, segments, content) {
        if (segments.length === 1 && segments[0] === 'catalog.json' && failCatalog) throw new Error('simulated catalog write failure');
        files.set(area + '/' + segments.join('/'), content);
      },
      async delete(area, segments) { return files.delete(area + '/' + segments.join('/')); }
    };
    const store = new GlobalPromptSkillStore(io);
    await store.createPrompt({ id: 'rollback-prompt', name: 'Before', description: 'Original', content: 'Original prompt body', tags: [] });
    await store.setPromptEnabled('rollback-prompt', true);
    failCatalog = true;
    await expect(store.updatePrompt({ id: 'rollback-prompt', name: 'After', description: 'Changed', content: 'Changed body', tags: [] })).rejects.toThrow('simulated catalog write failure');
    failCatalog = false;
    await expect(store.getPrompt('rollback-prompt')).resolves.toMatchObject({ name: 'Before', content: 'Original prompt body', enabled: true, version: 2 });

    await store.createSkill({ id: 'rollback-skill', name: 'Before skill', description: 'Original skill', content: 'Original skill body', tags: [] });
    await store.setSkillEnabled('rollback-skill', true);
    failCatalog = true;
    await expect(store.updateSkill({ id: 'rollback-skill', name: 'After skill', description: 'Changed skill', content: 'Changed skill body', tags: [] })).rejects.toThrow('simulated catalog write failure');
    failCatalog = false;
    await expect(store.getSkill('rollback-skill')).resolves.toMatchObject({ name: 'Before skill', content: 'Original skill body', enabled: true, version: 2 });
  });

  it('serializes concurrent catalog mutations and rejects invalid metadata', async () => {
    const { store } = createMemoryStore();
    const create = (id: string) => store.createPrompt({ id, name: id, description: 'Description', content: 'Content', tags: [] });
    await Promise.all([create('alpha'), create('beta'), create('gamma')]);
    await expect(store.listPrompts()).resolves.toMatchObject({ prompts: [{ id: 'alpha' }, { id: 'beta' }, { id: 'gamma' }] });
    await expect(store.createPrompt({ id: 'bad_id', name: 'Bad', description: 'Description', content: 'Content', tags: [] })).rejects.toMatchObject({ code: 'PROMPT_SKILL_ID_INVALID' });
    await expect(store.createPrompt({ id: 'bad-tag', name: 'Bad', description: 'Description', content: 'Content', tags: ['not valid'] })).rejects.toMatchObject({ code: 'PROMPT_SKILL_TAG_INVALID' });
    await expect(create('alpha')).rejects.toMatchObject({ code: 'PROMPT_ALREADY_EXISTS' });
  });
});
