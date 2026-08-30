export type CefrLevel = 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
export type EnglishVariant = 'american' | 'british';
export type Register = 'casual' | 'neutral' | 'formal';
export type AnalysisModule = 'translation' | 'phrases' | 'keywords' | 'structure' | 'grammar' | 'collocations' | 'examples' | 'pitfalls';

export interface AIProfile {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface ConnectionTestResult {
  content: string;
  jsonMode: 'json_schema' | 'prompt';
  detail: string;
}

export interface Settings {
  version: 3;
  activeProfileId: string;
  profiles: AIProfile[];
  templates: AnalysisTemplate[];
  defaultTemplateId: string;
  cefr: CefrLevel;
  variant: EnglishVariant;
  register: Register;
}

export interface AnalysisTemplate {
  id: string;
  name: string;
  modules: AnalysisModule[];
  extraInstructions: string;
}

export interface SelectionContext {
  snapshotId: string;
  tabId: number;
  selectedText: string;
  sentenceText?: string;
  selectionStart?: number;
  selectionEnd?: number;
  contextBefore: string;
  contextAfter: string;
  pageTitle: string;
  pageUrl: string;
  capturedAt: number;
}

export interface PhraseAnalysis {
  sourceQuote: string;
  english: string;
  meaningZh: string;
  usageNote: string;
}

export interface KeywordAnalysis {
  sourceTerm: string;
  english: string;
  explanation: string;
}

export interface StructureAnalysis {
  sourceQuote: string;
  role: string;
  logic: string;
}

export interface GrammarPoint {
  sourceQuote: string;
  pattern: string;
  explanation: string;
}

export interface CollocationAnalysis {
  sourceQuote: string;
  english: string;
  explanation: string;
}

export interface ExampleSentence {
  phrase: string;
  sentence: string;
  translationZh: string;
}

export interface Pitfall {
  sourceQuote: string;
  warning: string;
  betterExpression: string;
}

export interface AnalysisResult {
  naturalTranslation: string;
  selectedTranslation?: string;
  summary: string;
  phrases: PhraseAnalysis[];
  keywords: KeywordAnalysis[];
  structure: StructureAnalysis[];
  grammar: GrammarPoint[];
  collocations: CollocationAnalysis[];
  examples: ExampleSentence[];
  pitfalls: Pitfall[];
}

export interface FollowUpMessage {
  role: 'user' | 'assistant';
  content: string;
}

export interface AnalysisSession {
  selection: SelectionContext;
  result: AnalysisResult;
  followUps: FollowUpMessage[];
  analysisDurationMs?: number;
}

export interface NotebookEntry extends PhraseAnalysis {
  id: string;
  kind?: 'phrase' | 'sentence' | 'selection';
  analyzedText?: string;
  contextBefore?: string;
  contextAfter?: string;
  analysisTemplateName?: string;
  analysis?: AnalysisResult;
  sourceSentence: string;
  naturalTranslation: string;
  pageTitle: string;
  pageUrl: string;
  tags: string[];
  createdAt: number;
  status: NotebookStatus;
  rating?: 1 | 2 | 3 | 4 | 5;
  reviewCount: number;
  nextReviewAt: number;
  lastReviewedAt?: number;
}

export type NotebookStatus = 'new' | 'learning' | 'mastered' | 'ignored';
export type ReviewOutcome = 'forgot' | 'hard' | 'remembered';

export type RuntimeMessage =
  | { type: 'ACTIVATE_SELECTION' }
  | { type: 'CAPTURE_SELECTION'; fallbackText?: string }
  | { type: 'SELECTION_CAPTURED'; payload: Omit<SelectionContext, 'tabId'> }
  | { type: 'SELECTION_UPDATED'; payload: SelectionContext }
  | { type: 'ANALYSIS_UPDATED'; payload: AnalysisSession }
  | { type: 'GET_ACTIVE_SELECTION' }
  | { type: 'GET_ACTIVE_ANALYSIS' }
  | { type: 'ANALYZE'; payload: { selection: SelectionContext; templateId?: string } }
  | { type: 'FOLLOW_UP'; payload: { snapshotId: string; question: string } }
  | { type: 'CLEAR_FOLLOW_UP'; payload: { snapshotId: string } }
  | { type: 'QUICK_ANALYZE'; payload: { selection: Omit<SelectionContext, 'tabId'>; templateId?: string } }
  | { type: 'OPEN_ANALYSIS_SIDEPANEL' }
  | { type: 'TOGGLE_ANALYSIS_SIDEPANEL' }
  | { type: 'FETCH_MODELS'; payload: AIProfile }
  | { type: 'TEST_CONNECTION'; payload: AIProfile }
  | { type: 'REPLACE_PHRASE'; payload: { snapshotId: string; sourceQuote: string; english: string; meaningZh: string } }
  | { type: 'REPLACE_ALL'; payload: { snapshotId: string; english: string } }
  | { type: 'REPLACE_SENTENCE'; payload: { snapshotId: string; english: string } }
  | { type: 'REPLACEMENT_RESTORED'; payload: { snapshotId: string; replacementId: string } }
  | { type: 'UNDO_REPLACEMENT'; payload: { snapshotId: string; replacementId?: string } };
