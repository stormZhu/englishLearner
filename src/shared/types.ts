export type CefrLevel = 'A2' | 'B1' | 'B2' | 'C1' | 'C2';
export type EnglishVariant = 'american' | 'british';
export type Register = 'casual' | 'neutral' | 'formal';

export interface AIProfile {
  id: string;
  name: string;
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface Settings {
  version: 2;
  activeProfileId: string;
  profiles: AIProfile[];
  cefr: CefrLevel;
  variant: EnglishVariant;
  register: Register;
}

export interface SelectionContext {
  snapshotId: string;
  tabId: number;
  selectedText: string;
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

export interface AnalysisResult {
  naturalTranslation: string;
  summary: string;
  phrases: PhraseAnalysis[];
  keywords: KeywordAnalysis[];
  structure: StructureAnalysis[];
}

export interface AnalysisSession {
  selection: SelectionContext;
  result: AnalysisResult;
}

export interface NotebookEntry extends PhraseAnalysis {
  id: string;
  sourceSentence: string;
  naturalTranslation: string;
  pageTitle: string;
  pageUrl: string;
  tags: string[];
  createdAt: number;
}

export type RuntimeMessage =
  | { type: 'ACTIVATE_SELECTION' }
  | { type: 'CAPTURE_SELECTION'; fallbackText?: string }
  | { type: 'SELECTION_CAPTURED'; payload: Omit<SelectionContext, 'tabId'> }
  | { type: 'SELECTION_UPDATED'; payload: SelectionContext }
  | { type: 'ANALYSIS_UPDATED'; payload: AnalysisSession }
  | { type: 'GET_ACTIVE_SELECTION' }
  | { type: 'GET_ACTIVE_ANALYSIS' }
  | { type: 'ANALYZE'; payload: SelectionContext }
  | { type: 'QUICK_ANALYZE'; payload: Omit<SelectionContext, 'tabId'> }
  | { type: 'OPEN_ANALYSIS_SIDEPANEL' }
  | { type: 'TOGGLE_ANALYSIS_SIDEPANEL' }
  | { type: 'FETCH_MODELS'; payload: AIProfile }
  | { type: 'TEST_CONNECTION'; payload: AIProfile }
  | { type: 'REPLACE_PHRASE'; payload: { snapshotId: string; sourceQuote: string; english: string; meaningZh: string } }
  | { type: 'REPLACE_ALL'; payload: { snapshotId: string; english: string } }
  | { type: 'REPLACEMENT_RESTORED'; payload: { snapshotId: string; replacementId: string } }
  | { type: 'UNDO_REPLACEMENT'; payload: { snapshotId: string; replacementId?: string } };
