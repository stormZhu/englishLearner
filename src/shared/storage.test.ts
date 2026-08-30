import { activeProfile, normalizeNotebookEntry, normalizeSettings } from './storage';

describe('settings migration', () => {
  it('migrates a v1 single configuration without losing credentials', () => {
    const settings = normalizeSettings({
      version: 1,
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'secret',
      model: 'model-a',
      cefr: 'C1',
      variant: 'british',
      register: 'formal'
    });
    expect(settings.version).toBe(3);
    expect(settings.templates).toHaveLength(1);
    expect(settings.profiles).toHaveLength(1);
    expect(activeProfile(settings)).toMatchObject({
      name: '默认配置',
      baseUrl: 'https://api.example.com/v1',
      apiKey: 'secret',
      model: 'model-a'
    });
    expect(settings.cefr).toBe('C1');
  });

  it('falls back to the first profile when active id is invalid', () => {
    const settings = normalizeSettings({
      version: 2,
      activeProfileId: 'missing',
      profiles: [{ id: 'one', name: 'One', baseUrl: 'https://one.test/v1', apiKey: 'key', model: 'm' }]
    });
    expect(settings.activeProfileId).toBe('one');
    expect(settings.version).toBe(3);
    expect(settings.defaultTemplateId).toBe(settings.templates[0].id);
  });

  it('migrates v2 profiles and adds a default analysis template', () => {
    const settings = normalizeSettings({
      version: 2,
      activeProfileId: 'one',
      profiles: [{ id: 'one', name: 'One', baseUrl: 'https://one.test/v1', apiKey: 'key', model: 'm' }]
    });
    expect(settings.version).toBe(3);
    expect(settings.templates[0].modules).toContain('grammar');
  });
});

describe('notebook migration', () => {
  it('adds review fields without changing existing content', () => {
    const entry = normalizeNotebookEntry({ id: 'old', sourceQuote: '测试', english: 'test', createdAt: 1000, tags: ['技术', '技术'] });
    expect(entry).toMatchObject({ id: 'old', sourceQuote: '测试', english: 'test', status: 'new', reviewCount: 0, nextReviewAt: 1000, tags: ['技术'] });
  });
});
