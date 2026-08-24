import { chatCompletionsUrl, normalizeBaseUrl, permissionPattern } from './url';

describe('API URL helpers', () => {
  it('normalizes compatible API URLs', () => {
    expect(normalizeBaseUrl(' https://api.example.com/v1/ ')).toBe('https://api.example.com/v1');
    expect(chatCompletionsUrl('https://api.example.com/v1/')).toBe('https://api.example.com/v1/chat/completions');
    expect(permissionPattern('https://api.example.com/v1')).toBe('https://api.example.com/*');
  });

  it('allows local HTTP and rejects remote HTTP', () => {
    expect(normalizeBaseUrl('http://localhost:11434/v1')).toBe('http://localhost:11434/v1');
    expect(() => normalizeBaseUrl('http://example.com/v1')).toThrow(/HTTPS/);
  });
});
