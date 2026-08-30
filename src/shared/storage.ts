import type { AIProfile, AnalysisModule, AnalysisTemplate, NotebookEntry, NotebookStatus, Settings } from './types';

const SETTINGS_KEY = 'englishLearner.settings.v1';
const NOTEBOOK_KEY = 'englishLearner.notebook.v1';
export const ACTIVE_SELECTION_KEY = 'englishLearner.activeSelection';
export const ACTIVE_ANALYSIS_KEY = 'englishLearner.activeAnalysis';

export const defaultProfile: AIProfile = {
  id: 'default',
  name: '默认配置',
  baseUrl: 'https://api.openai.com/v1',
  apiKey: '',
  model: ''
};

export const defaultTemplate: AnalysisTemplate = {
  id: 'default-learning',
  name: '语言学习增强',
  modules: ['translation', 'phrases', 'keywords', 'structure', 'grammar', 'collocations', 'examples', 'pitfalls'],
  extraInstructions: ''
};

export const defaultSettings: Settings = {
  version: 3,
  activeProfileId: defaultProfile.id,
  profiles: [{ ...defaultProfile }],
  templates: [{ ...defaultTemplate, modules: [...defaultTemplate.modules] }],
  defaultTemplateId: defaultTemplate.id,
  cefr: 'B2',
  variant: 'american',
  register: 'neutral'
};

export async function getSettings(): Promise<Settings> {
  const stored = await chrome.storage.local.get(SETTINGS_KEY);
  const settings = normalizeSettings(stored[SETTINGS_KEY]);
  if (stored[SETTINGS_KEY] && (stored[SETTINGS_KEY] as { version?: number }).version !== 3) {
    await saveSettings(settings);
  }
  return settings;
}

export async function saveSettings(settings: Settings): Promise<void> {
  await chrome.storage.local.set({ [SETTINGS_KEY]: settings });
}

export function activeProfile(settings: Settings): AIProfile {
  return settings.profiles.find((profile) => profile.id === settings.activeProfileId) ?? settings.profiles[0];
}

export function defaultTemplateFor(settings: Settings): AnalysisTemplate {
  return settings.templates.find((template) => template.id === settings.defaultTemplateId) ?? settings.templates[0];
}

export function normalizeSettings(value: unknown): Settings {
  if (!value || typeof value !== 'object') return cloneDefaultSettings();
  const raw = value as Record<string, unknown>;
  if ((raw.version === 2 || raw.version === 3) && Array.isArray(raw.profiles) && raw.profiles.length > 0) {
    const profiles = raw.profiles.map((profile, index) => normalizeProfile(profile, index));
    const templates = raw.version === 3 ? normalizeTemplates(raw.templates) : [{ ...defaultTemplate, modules: [...defaultTemplate.modules] }];
    const requestedActiveId = typeof raw.activeProfileId === 'string' ? raw.activeProfileId : '';
    const requestedTemplateId = typeof raw.defaultTemplateId === 'string' ? raw.defaultTemplateId : '';
    return {
      version: 3,
      activeProfileId: profiles.some((profile) => profile.id === requestedActiveId) ? requestedActiveId : profiles[0].id,
      profiles,
      templates,
      defaultTemplateId: templates.some((template) => template.id === requestedTemplateId) ? requestedTemplateId : templates[0].id,
      cefr: isOneOf(raw.cefr, ['A2', 'B1', 'B2', 'C1', 'C2']) ? raw.cefr : defaultSettings.cefr,
      variant: isOneOf(raw.variant, ['american', 'british']) ? raw.variant : defaultSettings.variant,
      register: isOneOf(raw.register, ['casual', 'neutral', 'formal']) ? raw.register : defaultSettings.register
    };
  }

  const migratedProfile: AIProfile = {
    ...defaultProfile,
    baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl : defaultProfile.baseUrl,
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey : '',
    model: typeof raw.model === 'string' ? raw.model : ''
  };
  const migrated = normalizeLegacyPreferences(raw);
  return {
    ...cloneDefaultSettings(),
    profiles: [migratedProfile],
    ...migrated
  };
}

function normalizeLegacyPreferences(raw: Record<string, unknown>): Pick<Settings, 'cefr' | 'variant' | 'register'> {
  return {
    cefr: isOneOf(raw.cefr, ['A2', 'B1', 'B2', 'C1', 'C2']) ? raw.cefr : defaultSettings.cefr,
    variant: isOneOf(raw.variant, ['american', 'british']) ? raw.variant : defaultSettings.variant,
    register: isOneOf(raw.register, ['casual', 'neutral', 'formal']) ? raw.register : defaultSettings.register
  };
}

function normalizeTemplates(value: unknown): AnalysisTemplate[] {
  if (!Array.isArray(value) || !value.length) return [{ ...defaultTemplate, modules: [...defaultTemplate.modules] }];
  const templates = value.map((item, index) => normalizeTemplate(item, index));
  return templates.length ? templates : [{ ...defaultTemplate, modules: [...defaultTemplate.modules] }];
}

function normalizeTemplate(value: unknown, index: number): AnalysisTemplate {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const modules = Array.isArray(raw.modules)
    ? raw.modules.filter((module): module is AnalysisModule => isOneOf(module, analysisModules))
    : [...defaultTemplate.modules];
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `template-${index + 1}`,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : `模板 ${index + 1}`,
    modules: modules.length ? [...new Set(modules)] : ['translation'],
    extraInstructions: typeof raw.extraInstructions === 'string' ? raw.extraInstructions : ''
  };
}

const analysisModules: readonly AnalysisModule[] = ['translation', 'phrases', 'keywords', 'structure', 'grammar', 'collocations', 'examples', 'pitfalls'];

function normalizeProfile(value: unknown, index: number): AIProfile {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  return {
    id: typeof raw.id === 'string' && raw.id ? raw.id : `profile-${index + 1}`,
    name: typeof raw.name === 'string' && raw.name.trim() ? raw.name.trim() : `配置 ${index + 1}`,
    baseUrl: typeof raw.baseUrl === 'string' ? raw.baseUrl : defaultProfile.baseUrl,
    apiKey: typeof raw.apiKey === 'string' ? raw.apiKey : '',
    model: typeof raw.model === 'string' ? raw.model : ''
  };
}

function cloneDefaultSettings(): Settings {
  return {
    ...defaultSettings,
    profiles: defaultSettings.profiles.map((profile) => ({ ...profile })),
    templates: defaultSettings.templates.map((template) => ({ ...template, modules: [...template.modules] }))
  };
}

function isOneOf<T extends string>(value: unknown, values: readonly T[]): value is T {
  return typeof value === 'string' && values.includes(value as T);
}

export async function getNotebook(): Promise<NotebookEntry[]> {
  const stored = await chrome.storage.local.get(NOTEBOOK_KEY);
  const raw = stored[NOTEBOOK_KEY];
  if (!Array.isArray(raw)) return [];
  const entries = raw.map((entry, index) => normalizeNotebookEntry(entry, index));
  if (JSON.stringify(raw) !== JSON.stringify(entries)) await saveNotebook(entries);
  return entries;
}

export async function saveNotebook(entries: NotebookEntry[]): Promise<void> {
  await chrome.storage.local.set({ [NOTEBOOK_KEY]: entries });
}

export function normalizeNotebookEntry(value: unknown, index = 0): NotebookEntry {
  const raw = value && typeof value === 'object' ? value as Record<string, unknown> : {};
  const createdAt = typeof raw.createdAt === 'number' && Number.isFinite(raw.createdAt) ? raw.createdAt : Date.now();
  const status = isNotebookStatus(raw.status) ? raw.status : 'new';
  const rating = isRating(raw.rating) ? raw.rating : undefined;
  const tags = Array.isArray(raw.tags) ? [...new Set(raw.tags.filter((tag): tag is string => typeof tag === 'string' && Boolean(tag.trim())).map((tag) => tag.trim()))].slice(0, 20) : [];
  return {
    sourceQuote: typeof raw.sourceQuote === 'string' ? raw.sourceQuote : '',
    english: typeof raw.english === 'string' ? raw.english : '',
    meaningZh: typeof raw.meaningZh === 'string' ? raw.meaningZh : '',
    usageNote: typeof raw.usageNote === 'string' ? raw.usageNote : '',
    id: typeof raw.id === 'string' && raw.id ? raw.id : `notebook-${index + 1}`,
    kind: raw.kind === 'sentence' || raw.kind === 'selection' || raw.kind === 'phrase' ? raw.kind : 'phrase',
    analyzedText: typeof raw.analyzedText === 'string' ? raw.analyzedText : undefined,
    contextBefore: typeof raw.contextBefore === 'string' ? raw.contextBefore : undefined,
    contextAfter: typeof raw.contextAfter === 'string' ? raw.contextAfter : undefined,
    analysisTemplateName: typeof raw.analysisTemplateName === 'string' ? raw.analysisTemplateName : undefined,
    analysis: raw.analysis && typeof raw.analysis === 'object' ? raw.analysis as NotebookEntry['analysis'] : undefined,
    sourceSentence: typeof raw.sourceSentence === 'string' ? raw.sourceSentence : '',
    naturalTranslation: typeof raw.naturalTranslation === 'string' ? raw.naturalTranslation : '',
    pageTitle: typeof raw.pageTitle === 'string' ? raw.pageTitle : '',
    pageUrl: typeof raw.pageUrl === 'string' ? raw.pageUrl : '',
    tags,
    createdAt,
    status,
    rating,
    reviewCount: typeof raw.reviewCount === 'number' && Number.isInteger(raw.reviewCount) && raw.reviewCount >= 0 ? raw.reviewCount : 0,
    nextReviewAt: typeof raw.nextReviewAt === 'number' && Number.isFinite(raw.nextReviewAt) ? raw.nextReviewAt : createdAt,
    lastReviewedAt: typeof raw.lastReviewedAt === 'number' ? raw.lastReviewedAt : undefined
  };
}

function isNotebookStatus(value: unknown): value is NotebookStatus {
  return value === 'new' || value === 'learning' || value === 'mastered' || value === 'ignored';
}

function isRating(value: unknown): value is 1 | 2 | 3 | 4 | 5 {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}
