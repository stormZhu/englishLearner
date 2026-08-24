import { activeProfile, normalizeSettings } from './storage';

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
    expect(settings.version).toBe(2);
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
  });
});
