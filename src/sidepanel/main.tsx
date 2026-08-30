import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowLeft, BookMarked, BookmarkPlus, Check, ChevronRight, ExternalLink, Eye, EyeOff,
  FileText, KeyRound, Languages, LoaderCircle, MessageCircle, RotateCcw, Search, Send, Settings as SettingsIcon,
  CalendarDays, GraduationCap, ListFilter, Plus, RefreshCw, Sparkles, Trash2, WandSparkles, X
} from 'lucide-react';
import { activeProfile, defaultProfile, defaultTemplate, getNotebook, getSettings, saveNotebook, saveSettings } from '../shared/storage';
import type { AIProfile, AnalysisModule, AnalysisResult, AnalysisSession, AnalysisTemplate, ConnectionTestResult, FollowUpMessage, NotebookEntry, RuntimeMessage, SelectionContext, Settings } from '../shared/types';
import { normalizeBaseUrl, permissionPattern } from '../shared/url';
import { applyReview, isNotebookDue, statusLabel } from '../shared/notebook';
import './styles.css';

type MainView = 'analyze' | 'notebook' | 'settings';
type Response<T = unknown> = { ok: true } & T | { ok: false; error: string };

const analysisModuleLabels: Array<[AnalysisModule, string]> = [
  ['translation', '地道翻译'], ['phrases', '语境表达'], ['keywords', '关键词'], ['structure', '段落结构'],
  ['grammar', '语法要点'], ['collocations', '常用搭配'], ['examples', '英文例句'], ['pitfalls', '易错点']
];

function App() {
  const [view, setView] = useState<MainView>('analyze');
  const [selection, setSelection] = useState<SelectionContext | null>(null);
  const [analysis, setAnalysis] = useState<AnalysisResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [settings, setSettingsState] = useState<Settings | null>(null);
  const [notebook, setNotebook] = useState<NotebookEntry[]>([]);
  const [replacementIds, setReplacementIds] = useState<Record<number, string>>({});
  const [templateId, setTemplateId] = useState('');
  const [followUps, setFollowUps] = useState<FollowUpMessage[]>([]);
  const [followUpLoading, setFollowUpLoading] = useState(false);
  const [followUpError, setFollowUpError] = useState('');
  const [analysisDurationMs, setAnalysisDurationMs] = useState<number | undefined>();
  const activeSnapshotRef = useRef('');

  useEffect(() => {
    getSettings().then((loaded) => { setSettingsState(loaded); setTemplateId(loaded.defaultTemplateId); });
    getNotebook().then(setNotebook);
    sendMessage<{ tabId: number }>({ type: 'ACTIVATE_SELECTION' }).then((activation) => {
      Promise.all([
        sendMessage<{ selection: SelectionContext | null }>({ type: 'GET_ACTIVE_SELECTION' }),
        sendMessage<{ analysis: AnalysisSession | null }>({ type: 'GET_ACTIVE_ANALYSIS' })
      ]).then(([selectionResponse, analysisResponse]) => {
        const tabId = activation.ok ? activation.tabId : -1;
        const activeSelection = selectionResponse.ok && selectionResponse.selection?.tabId === tabId
          ? selectionResponse.selection
          : null;
        activeSnapshotRef.current = activeSelection?.snapshotId ?? '';
        setSelection(activeSelection);
        if (activeSelection && analysisResponse.ok && analysisResponse.analysis?.selection.snapshotId === activeSelection.snapshotId) {
          setAnalysis(analysisResponse.analysis.result);
          setAnalysisDurationMs(analysisResponse.analysis.analysisDurationMs);
          setFollowUps(analysisResponse.analysis.followUps ?? []);
        }
      });
    });
    const listener = (message: RuntimeMessage) => {
      if (message.type === 'SELECTION_UPDATED') {
        activeSnapshotRef.current = message.payload.snapshotId;
        setSelection(message.payload);
        setAnalysis(null);
        setAnalysisDurationMs(undefined);
        setFollowUps([]);
        setFollowUpLoading(false);
        setFollowUpError('');
        setReplacementIds({});
        setError('');
        setView('analyze');
      }
      if (message.type === 'REPLACEMENT_RESTORED') {
        setReplacementIds((current) => Object.fromEntries(
          Object.entries(current).filter(([, id]) => id !== message.payload.replacementId)
        ));
      }
      if (message.type === 'ANALYSIS_UPDATED') {
        activeSnapshotRef.current = message.payload.selection.snapshotId;
        setSelection(message.payload.selection);
        setAnalysis(message.payload.result);
        setAnalysisDurationMs(message.payload.analysisDurationMs);
        setFollowUps(message.payload.followUps ?? []);
        setFollowUpLoading(false);
        setFollowUpError('');
        setReplacementIds({});
        setError('');
        setView('analyze');
      }
    };
    chrome.runtime.onMessage.addListener(listener);
    return () => chrome.runtime.onMessage.removeListener(listener);
  }, []);

  async function analyze() {
    if (!selection || loading) return;
    const profile = settings ? activeProfile(settings) : null;
    if (!profile?.apiKey || !profile.model) {
      setView('settings');
      setError('请先完成 AI 配置');
      return;
    }
    setLoading(true);
    setError('');
    const response = await sendMessage<{ result: AnalysisResult; analysisDurationMs?: number }>({ type: 'ANALYZE', payload: { selection, templateId: templateId || undefined } });
    setLoading(false);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setAnalysis(response.result);
    setAnalysisDurationMs(response.analysisDurationMs);
    setFollowUps([]);
    setFollowUpError('');
  }

  async function askFollowUp(question: string): Promise<boolean> {
    if (!selection || !analysis || loading || followUpLoading) return false;
    const snapshotId = selection.snapshotId;
    setFollowUpLoading(true);
    setFollowUpError('');
    try {
      const response = await sendMessage<{ followUps: FollowUpMessage[] }>({
        type: 'FOLLOW_UP',
        payload: { snapshotId, question }
      });
      if (activeSnapshotRef.current !== snapshotId) return false;
      if (!response.ok) {
        setFollowUpError(response.error);
        return false;
      }
      setFollowUps(response.followUps);
      return true;
    } catch (caught) {
      if (activeSnapshotRef.current === snapshotId) setFollowUpError(caught instanceof Error ? caught.message : String(caught));
      return false;
    } finally {
      if (activeSnapshotRef.current === snapshotId) setFollowUpLoading(false);
    }
  }

  async function clearFollowUps() {
    if (!selection || loading || followUpLoading) return;
    const snapshotId = selection.snapshotId;
    try {
      const response = await sendMessage({ type: 'CLEAR_FOLLOW_UP', payload: { snapshotId } });
      if (activeSnapshotRef.current !== snapshotId) return;
      if (!response.ok) return setFollowUpError(response.error);
      setFollowUps([]);
      setFollowUpError('');
    } catch (caught) {
      if (activeSnapshotRef.current === snapshotId) setFollowUpError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  async function replacePhrase(index: number) {
    if (!selection || !analysis) return;
    const phrase = analysis.phrases[index];
    const response = await sendTab<{ replacementId: string }>(selection.tabId, {
      type: 'REPLACE_PHRASE',
      payload: { snapshotId: selection.snapshotId, ...phrase }
    });
    if (!response.ok) return setError(response.error);
    setReplacementIds((current) => ({ ...current, [index]: response.replacementId }));
  }

  async function undoPhrase(index: number) {
    if (!selection) return;
    const response = await sendTab(selection.tabId, {
      type: 'UNDO_REPLACEMENT',
      payload: { snapshotId: selection.snapshotId, replacementId: replacementIds[index] }
    });
    if (!response.ok) return setError(response.error);
    setReplacementIds((current) => {
      const next = { ...current };
      delete next[index];
      return next;
    });
  }

  async function replaceAll() {
    if (!selection || !analysis) return;
    const response = await sendTab(selection.tabId, {
      type: 'REPLACE_ALL',
      payload: { snapshotId: selection.snapshotId, english: analysis.selectedTranslation || analysis.naturalTranslation }
    });
    if (!response.ok) return setError(response.error);
    setReplacementIds({ [-1]: response.replacementId as string });
  }

  async function replaceSentence() {
    if (!selection || !analysis) return;
    const response = await sendTab(selection.tabId, {
      type: 'REPLACE_SENTENCE',
      payload: { snapshotId: selection.snapshotId, english: analysis.naturalTranslation }
    });
    if (!response.ok) return setError(response.error);
    setReplacementIds({ [-2]: response.replacementId as string });
  }

  async function undoAll() {
    if (!selection) return;
    const response = await sendTab(selection.tabId, {
      type: 'UNDO_REPLACEMENT', payload: { snapshotId: selection.snapshotId }
    });
    if (!response.ok) return setError(response.error);
    setReplacementIds({});
  }

  async function savePhrase(index: number) {
    if (!selection || !analysis) return;
    const phrase = analysis.phrases[index];
    if (notebook.some((entry) => entry.english === phrase.english && entry.pageUrl === selection.pageUrl && entry.sourceQuote === phrase.sourceQuote)) return;
    const entry: NotebookEntry = {
      ...phrase,
      id: crypto.randomUUID(),
      kind: 'phrase',
      analyzedText: selection.selectedText,
      contextBefore: selection.contextBefore,
      contextAfter: selection.contextAfter,
      analysisTemplateName: activeAnalysisTemplateName(settings, templateId),
      analysis,
      sourceSentence: sentenceContaining(selection.sentenceText || selection.selectedText, phrase.sourceQuote),
      naturalTranslation: analysis.naturalTranslation,
      pageTitle: selection.pageTitle,
      pageUrl: selection.pageUrl,
      tags: [],
      createdAt: Date.now(),
      status: 'new', reviewCount: 0, nextReviewAt: Date.now()
    };
    const next = [entry, ...notebook];
    setNotebook(next);
    await saveNotebook(next);
  }

  async function saveTranslation(kind: 'sentence' | 'selection') {
    if (!selection || !analysis) return;
    const sourceSentence = selection.sentenceText || selection.selectedText;
    const sourceQuote = kind === 'sentence' ? sourceSentence : selection.selectedText;
    const english = kind === 'sentence'
      ? analysis.naturalTranslation
      : analysis.selectedTranslation || analysis.naturalTranslation;
    if (notebook.some((entry) => entry.english === english && entry.pageUrl === selection.pageUrl && entry.sourceQuote === sourceQuote)) return;
    const entry: NotebookEntry = {
      id: crypto.randomUUID(),
      kind,
      analyzedText: selection.selectedText,
      contextBefore: selection.contextBefore,
      contextAfter: selection.contextAfter,
      analysisTemplateName: activeAnalysisTemplateName(settings, templateId),
      analysis,
      sourceQuote,
      english,
      meaningZh: kind === 'sentence' ? '完整句子' : '选中内容',
      usageNote: analysis.summary,
      sourceSentence,
      naturalTranslation: analysis.naturalTranslation,
      pageTitle: selection.pageTitle,
      pageUrl: selection.pageUrl,
      tags: [],
      createdAt: Date.now(),
      status: 'new', reviewCount: 0, nextReviewAt: Date.now()
    };
    const next = [entry, ...notebook];
    setNotebook(next);
    await saveNotebook(next);
  }

  async function removeEntry(id: string) {
    const next = notebook.filter((entry) => entry.id !== id);
    setNotebook(next);
    await saveNotebook(next);
  }

  return (
    <div className="app-shell">
      <header className="app-header">
        <div className="brand"><span className="brand-mark">eL</span><span>englishLearner</span></div>
        <button className="icon-button" title="AI 设置" onClick={() => setView(view === 'settings' ? 'analyze' : 'settings')}>
          {view === 'settings' ? <X size={18} /> : <SettingsIcon size={18} />}
        </button>
      </header>

      {view !== 'settings' && (
        <nav className="tabs" aria-label="主导航">
          <button className={view === 'analyze' ? 'active' : ''} onClick={() => setView('analyze')}><WandSparkles size={16} />分析</button>
          <button className={view === 'notebook' ? 'active' : ''} onClick={() => setView('notebook')}><BookMarked size={16} />单词本 <span className="count">{notebook.length}</span></button>
        </nav>
      )}

      <main>
        {view === 'settings' && settings && (
          <SettingsView
            initial={settings}
            onSaved={(next) => { setSettingsState(next); setTemplateId(next.defaultTemplateId); setError(''); setView('analyze'); }}
            onCancel={() => setView('analyze')}
          />
        )}
        {view === 'analyze' && (
          <AnalysisView
            selection={selection}
            analysis={analysis}
            loading={loading}
            error={error}
            replacementIds={replacementIds}
            notebook={notebook}
            onAnalyze={analyze}
            onReplacePhrase={replacePhrase}
            onUndoPhrase={undoPhrase}
            onReplaceAll={replaceAll}
            onReplaceSentence={replaceSentence}
            onUndoAll={undoAll}
            onSavePhrase={savePhrase}
            onSaveTranslation={saveTranslation}
            onOpenSettings={() => setView('settings')}
            templates={settings?.templates ?? []}
            templateId={templateId}
            analysisDurationMs={analysisDurationMs}
            onTemplateChange={setTemplateId}
            followUps={followUps}
            followUpLoading={followUpLoading || loading}
            followUpError={followUpError}
            onFollowUp={askFollowUp}
            onClearFollowUps={clearFollowUps}
          />
        )}
        {view === 'notebook' && <NotebookView entries={notebook} onRemove={removeEntry} onUpdate={async (entry) => {
          const next = notebook.map((item) => item.id === entry.id ? entry : item);
          setNotebook(next);
          await saveNotebook(next);
        }} />}
      </main>
    </div>
  );
}

interface AnalysisViewProps {
  selection: SelectionContext | null;
  analysis: AnalysisResult | null;
  loading: boolean;
  error: string;
  replacementIds: Record<number, string>;
  notebook: NotebookEntry[];
  onAnalyze(): void;
  onReplacePhrase(index: number): void;
  onUndoPhrase(index: number): void;
  onReplaceAll(): void;
  onReplaceSentence(): void;
  onUndoAll(): void;
  onSavePhrase(index: number): void;
  onSaveTranslation(kind: 'sentence' | 'selection'): void;
  onOpenSettings(): void;
  templates: AnalysisTemplate[];
  templateId: string;
  analysisDurationMs?: number;
  onTemplateChange(id: string): void;
  followUps: FollowUpMessage[];
  followUpLoading: boolean;
  followUpError: string;
  onFollowUp(question: string): Promise<boolean>;
  onClearFollowUps(): void;
}

function AnalysisView(props: AnalysisViewProps) {
  const { selection, analysis, loading, error, replacementIds, notebook, templates, templateId, analysisDurationMs } = props;
  const activeTemplate = templates.find((template) => template.id === templateId);
  const enabled = (module: AnalysisModule) => !activeTemplate || activeTemplate.modules.includes(module);
  const sentenceSource = selection?.sentenceText || selection?.selectedText || '';
  const selectedEnglish = analysis?.selectedTranslation || analysis?.naturalTranslation || '';
  const sentenceSaved = Boolean(selection && analysis && notebook.some((entry) => entry.english === analysis.naturalTranslation && entry.pageUrl === selection.pageUrl && entry.sourceQuote === sentenceSource));
  const selectionSaved = Boolean(selection && analysis && notebook.some((entry) => entry.english === selectedEnglish && entry.pageUrl === selection.pageUrl && entry.sourceQuote === selection.selectedText));
  if (!selection) {
    return <div className="empty-state"><Languages size={28} /><h1>尚未选择文本</h1><p>在网页中选择一段中文后开始。</p></div>;
  }

  return (
    <div className="content-stack">
      {!analysis && (
        <section className="selection-preview">
          <div className="section-heading"><FileText size={16} /><h1>待分析选区</h1></div>
          {selection.contextBefore && <p className="context-muted">{selection.contextBefore}</p>}
          <blockquote><HighlightedSource selection={selection} /></blockquote>
          {selection.contextAfter && <p className="context-muted">{selection.contextAfter}</p>}
          <div className="source-line" title={selection.pageUrl}>{selection.pageTitle || new URL(selection.pageUrl).hostname}</div>
          <label className="field analysis-template-field"><span>分析模板</span><select value={templateId} onChange={(event) => props.onTemplateChange(event.target.value)}>{templates.map((template) => <option value={template.id} key={template.id}>{template.name}</option>)}</select></label>
          <button className="primary-button" disabled={loading} onClick={props.onAnalyze}>
            {loading ? <><LoaderCircle className="spin" size={17} />正在分析</> : <><Sparkles size={17} />发送给 AI</>}
          </button>
        </section>
      )}

      {error && <div className="error-banner"><span>{error}</span>{error.includes('配置') && <button onClick={props.onOpenSettings}>打开设置</button>}</div>}

      {analysis && (
        <>
          {enabled('translation') && <section className="result-section translation-section">
            <div className="section-heading"><Languages size={16} /><h2>地道表达</h2><span className="section-count">{templates.find((item) => item.id === templateId)?.name ?? '默认模板'}</span>{typeof analysisDurationMs === 'number' && <span className="analysis-duration">耗时 {formatDuration(analysisDurationMs)}</span>}</div>
            <span className="translation-label">完整句子</span>
            <HighlightedTranslation full={analysis.naturalTranslation} selected={analysis.selectedTranslation} />
            <span className="translation-label">选中内容</span>
            <p className="selected-translation">{analysis.selectedTranslation || analysis.naturalTranslation}</p>
            <p className="summary">{analysis.summary}</p>
            <div className="analysis-template-inline"><select value={templateId} onChange={(event) => props.onTemplateChange(event.target.value)}>{templates.map((template) => <option value={template.id} key={template.id}>{template.name}</option>)}</select><button className="text-button" disabled={loading} onClick={props.onAnalyze}>{loading ? '分析中...' : '用此模板重分析'}</button></div>
            <div className="command-row">
              <button className="secondary-button" disabled={Object.keys(replacementIds).length > 0} onClick={props.onReplaceSentence}><WandSparkles size={15} />替换完整句子</button>
              <button className="secondary-button" disabled={Object.keys(replacementIds).length > 0} onClick={props.onReplaceAll}><WandSparkles size={15} />替换选中内容</button>
              {Object.keys(replacementIds).length > 0 && <button className="secondary-button" onClick={props.onUndoAll}><RotateCcw size={15} />全部撤销</button>}
            </div>
            <div className="collection-row">
              <button className="text-button" disabled={sentenceSaved} onClick={() => props.onSaveTranslation('sentence')}>{sentenceSaved ? <Check size={14} /> : <BookmarkPlus size={14} />}{sentenceSaved ? '完整句子已收藏' : '收藏完整句子'}</button>
              <button className="text-button" disabled={selectionSaved} onClick={() => props.onSaveTranslation('selection')}>{selectionSaved ? <Check size={14} /> : <BookmarkPlus size={14} />}{selectionSaved ? '选中内容已收藏' : '收藏选中内容'}</button>
            </div>
          </section>}

          {enabled('phrases') && <section className="result-section">
            <div className="section-heading"><Sparkles size={16} /><h2>语境表达</h2><span className="section-count">{analysis.phrases.length}</span></div>
            <div className="phrase-list">
              {analysis.phrases.map((phrase, index) => {
                const saved = notebook.some((entry) => entry.english === phrase.english && entry.pageUrl === selection.pageUrl && entry.sourceQuote === phrase.sourceQuote);
                const replaceable = selection.selectedText.includes(phrase.sourceQuote);
                return (
                  <article className="phrase-item" key={`${phrase.sourceQuote}-${index}`}>
                    <div className="phrase-pair"><span>{phrase.sourceQuote}</span><strong>{phrase.english}</strong></div>
                    <p>{phrase.meaningZh}</p>
                    <p className="usage-note">{phrase.usageNote}</p>
                    <div className="command-row">
                      {replacementIds[index]
                        ? <button className="text-button" onClick={() => props.onUndoPhrase(index)}><RotateCcw size={14} />撤销</button>
                        : <button className="text-button" disabled={!replaceable || Boolean(replacementIds[-1] || replacementIds[-2])} onClick={() => props.onReplacePhrase(index)}><WandSparkles size={14} />替换此处</button>}
                      <button className="text-button" disabled={saved} onClick={() => props.onSavePhrase(index)}>{saved ? <Check size={14} /> : <BookmarkPlus size={14} />}{saved ? '已收藏' : '收藏'}</button>
                    </div>
                  </article>
                );
              })}
            </div>
          </section>}

          {enabled('keywords') && <section className="result-section">
            <div className="section-heading"><KeyRound size={16} /><h2>关键词</h2></div>
            <div className="keyword-list">
              {analysis.keywords.map((keyword, index) => (
                <div className="keyword-row" key={`${keyword.sourceTerm}-${index}`}>
                  <div><strong>{keyword.sourceTerm}</strong><span>{keyword.english}</span></div><p>{keyword.explanation}</p>
                </div>
              ))}
            </div>
          </section>}

          {enabled('structure') && <section className="result-section">
            <div className="section-heading"><FileText size={16} /><h2>段落结构</h2></div>
            <div className="structure-list">
              {analysis.structure.map((item, index) => (
                <div className="structure-row" key={`${item.sourceQuote}-${index}`}><span className="step">{index + 1}</span><div><strong>{item.role}</strong><p>{item.sourceQuote}</p><small>{item.logic}</small></div></div>
              ))}
            </div>
          </section>}

          {(analysis.grammar ?? []).length > 0 && <section className="result-section"><div className="section-heading"><FileText size={16} /><h2>语法要点</h2><span className="section-count">{analysis.grammar?.length}</span></div><div className="learning-list">{(analysis.grammar ?? []).map((item, index) => <article className="learning-row" key={`${item.sourceQuote}-${index}`}><strong>{item.pattern}</strong><span>{item.sourceQuote}</span><p>{item.explanation}</p></article>)}</div></section>}
          {(analysis.collocations ?? []).length > 0 && <section className="result-section"><div className="section-heading"><Sparkles size={16} /><h2>常用搭配</h2><span className="section-count">{analysis.collocations?.length}</span></div><div className="learning-list">{(analysis.collocations ?? []).map((item, index) => <article className="learning-row" key={`${item.sourceQuote}-${index}`}><div><strong>{item.sourceQuote}</strong><span>{item.english}</span></div><p>{item.explanation}</p></article>)}</div></section>}
          {(analysis.examples ?? []).length > 0 && <section className="result-section"><div className="section-heading"><Languages size={16} /><h2>英文例句</h2><span className="section-count">{analysis.examples?.length}</span></div><div className="learning-list">{(analysis.examples ?? []).map((item, index) => <article className="learning-row" key={`${item.phrase}-${index}`}><strong>{item.phrase}</strong><p className="example-en">{item.sentence}</p><p>{item.translationZh}</p></article>)}</div></section>}
          {(analysis.pitfalls ?? []).length > 0 && <section className="result-section"><div className="section-heading"><KeyRound size={16} /><h2>易错点</h2><span className="section-count">{analysis.pitfalls?.length}</span></div><div className="learning-list">{(analysis.pitfalls ?? []).map((item, index) => <article className="learning-row" key={`${item.sourceQuote}-${index}`}><strong>{item.sourceQuote}</strong><p>{item.warning}</p><p className="better-expression">推荐：{item.betterExpression}</p></article>)}</div></section>}
          <FollowUpView
            messages={props.followUps}
            loading={props.followUpLoading}
            error={props.followUpError}
            onSubmit={props.onFollowUp}
            onClear={props.onClearFollowUps}
          />
        </>
      )}
    </div>
  );
}

function HighlightedSource({ selection }: { selection: SelectionContext }) {
  const text = selection.sentenceText || selection.selectedText;
  const start = validSelectionStart(selection, text);
  if (start < 0) return <>{selection.selectedText}</>;
  const end = start + selection.selectedText.length;
  return <>{text.slice(0, start)}<mark>{text.slice(start, end)}</mark>{text.slice(end)}</>;
}

function HighlightedTranslation({ full, selected }: { full: string; selected?: string }) {
  if (!selected) return <p className="translation">{full}</p>;
  let start = full.indexOf(selected);
  if (start < 0) start = full.toLocaleLowerCase().indexOf(selected.toLocaleLowerCase());
  if (start < 0) return <p className="translation">{full}</p>;
  const end = start + selected.length;
  return <p className="translation">{full.slice(0, start)}<mark>{full.slice(start, end)}</mark>{full.slice(end)}</p>;
}

function validSelectionStart(selection: SelectionContext, sentenceText: string): number {
  if (
    typeof selection.selectionStart === 'number' &&
    selection.selectionStart >= 0 &&
    sentenceText.slice(selection.selectionStart, selection.selectionStart + selection.selectedText.length) === selection.selectedText
  ) return selection.selectionStart;
  return sentenceText.indexOf(selection.selectedText);
}

function FollowUpView({ messages, loading, error, onSubmit, onClear }: {
  messages: FollowUpMessage[];
  loading: boolean;
  error: string;
  onSubmit(question: string): Promise<boolean>;
  onClear(): void;
}) {
  const [question, setQuestion] = useState('');
  const [pendingQuestion, setPendingQuestion] = useState('');
  const endRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'nearest' });
  }, [messages, pendingQuestion, loading]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    const value = question.trim();
    if (!value || loading) return;
    setPendingQuestion(value);
    const sent = await onSubmit(value);
    setPendingQuestion('');
    if (sent) setQuestion('');
  }

  return (
    <section className="result-section follow-up-section">
      <div className="section-heading">
        <MessageCircle size={16} />
        <h2>继续追问</h2>
        {messages.length > 0 && <button className="text-button section-action" disabled={loading} onClick={onClear}>清空</button>}
      </div>
      {(messages.length > 0 || pendingQuestion) && <div className="follow-up-list" aria-live="polite">
        {messages.map((message, index) => (
          <div className={`follow-up-message ${message.role}`} key={`${message.role}-${index}`}>
            <span>{message.role === 'user' ? '你' : 'AI'}</span>
            <p>{message.content}</p>
          </div>
        ))}
        {pendingQuestion && <div className="follow-up-message user pending"><span>你</span><p>{pendingQuestion}</p></div>}
        {loading && <div className="follow-up-message assistant pending"><span>AI</span><p><LoaderCircle className="spin" size={15} />正在回答</p></div>}
        <div ref={endRef} />
      </div>}
      {error && <div className="follow-up-error">{error}</div>}
      <form className="follow-up-form" onSubmit={submit}>
        <textarea
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
          maxLength={2000}
          rows={3}
          placeholder="对这次分析还有什么疑问？"
          aria-label="追问内容"
        />
        <button className="primary-button follow-up-send" type="submit" disabled={loading || !question.trim()} title="发送追问">
          {loading ? <LoaderCircle className="spin" size={17} /> : <Send size={17} />}
        </button>
      </form>
      <p className="follow-up-hint">Enter 发送，Shift + Enter 换行</p>
    </section>
  );
}

type NotebookFilter = 'all' | 'due' | NotebookEntry['status'];

function NotebookView({ entries, onRemove, onUpdate }: {
  entries: NotebookEntry[];
  onRemove(id: string): void;
  onUpdate(entry: NotebookEntry): Promise<void>;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<NotebookFilter>('all');
  const [reviewing, setReviewing] = useState(false);
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return entries.filter((entry) => {
      const matchesQuery = !normalized || notebookSearchText(entry).includes(normalized);
      const matchesFilter = filter === 'all' || (filter === 'due' ? isNotebookDue(entry) : entry.status === filter);
      return matchesQuery && matchesFilter;
    });
  }, [entries, filter, query]);
  const dueCount = entries.filter((entry) => isNotebookDue(entry)).length;
  const tags = useMemo(() => [...new Set(entries.flatMap((entry) => entry.tags))].sort(), [entries]);

  if (reviewing) {
    return <ReviewView entries={entries.filter((entry) => isNotebookDue(entry))} onUpdate={onUpdate} onClose={() => setReviewing(false)} />;
  }
  return (
    <div className="content-stack">
      <div className="notebook-toolbar">
        <div className="search-field"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索表达、上下文或分析" /></div>
        <button className="primary-button review-button" disabled={!dueCount} onClick={() => setReviewing(true)}><GraduationCap size={16} />复习 {dueCount ? `(${dueCount})` : ''}</button>
      </div>
      <div className="notebook-filters">
        <ListFilter size={15} />
        {([['all', '全部'], ['due', `待复习${dueCount ? ` ${dueCount}` : ''}`], ['new', '新收藏'], ['learning', '学习中'], ['mastered', '已掌握'], ['ignored', '已忽略']] as Array<[NotebookFilter, string]>).map(([value, label]) => <button key={value} className={filter === value ? 'active' : ''} onClick={() => setFilter(value)}>{label}</button>)}
      </div>
      {tags.length > 0 && <div className="notebook-tags"><span>标签</span>{tags.map((tag) => <button key={tag} className={query === tag ? 'active' : ''} onClick={() => setQuery(tag)}>{tag}</button>)}</div>}
      {!entries.length && <div className="empty-state compact"><BookMarked size={26} /><h1>单词本为空</h1></div>}
      {entries.length > 0 && !filtered.length && <div className="empty-state compact"><CalendarDays size={26} /><h1>没有匹配的记录</h1><p>尝试切换状态或清空搜索。</p></div>}
      <div className="notebook-list">
        {filtered.map((entry) => (
          <article className="notebook-item" key={entry.id}>
            <div className="notebook-heading"><div><strong>{entry.english}</strong><span>{notebookEntryLabel(entry)}</span></div><button className="icon-button small" title="删除" onClick={() => onRemove(entry.id)}><Trash2 size={15} /></button></div>
            <div className="notebook-controls">
              <select className="notebook-status" value={entry.status} onChange={(event) => void onUpdate({ ...entry, status: event.target.value as NotebookEntry['status'] })}>{(['new', 'learning', 'mastered', 'ignored'] as NotebookEntry['status'][]).map((status) => <option value={status} key={status}>{statusLabel(status)}</option>)}</select>
              <select className="notebook-rating" value={entry.rating ?? ''} aria-label="评分" onChange={(event) => void onUpdate({ ...entry, rating: event.target.value ? Number(event.target.value) as NotebookEntry['rating'] : undefined })}><option value="">未评分</option>{[1, 2, 3, 4, 5].map((rating) => <option value={rating} key={rating}>{'★'.repeat(rating)} {rating}/5</option>)}</select>
              {entry.nextReviewAt > Date.now() && entry.status !== 'ignored' && <small>下次：{formatReviewDate(entry.nextReviewAt)}</small>}
            </div>
            <TagEditor entry={entry} onUpdate={onUpdate} />
            <p className="source-quote">{entry.sourceQuote}</p>
            {entry.sourceSentence.trim() !== entry.sourceQuote.trim() && <p>{entry.sourceSentence}</p>}
            <p className="usage-note">{entry.usageNote}</p>
            {entry.analysis && <NotebookAnalysis entry={entry} />}
            <button className="source-link" onClick={() => chrome.tabs.create({ url: entry.pageUrl })}>{entry.pageTitle || new URL(entry.pageUrl).hostname}<ExternalLink size={13} /></button>
          </article>
        ))}
      </div>
    </div>
  );
}

function TagEditor({ entry, onUpdate }: { entry: NotebookEntry; onUpdate(entry: NotebookEntry): Promise<void> }) {
  const [value, setValue] = useState(entry.tags.join(', '));
  return <input className="tag-editor" value={value} placeholder="添加标签，用逗号分隔" onChange={(event) => setValue(event.target.value)} onBlur={() => {
    const tags = [...new Set(value.split(',').map((tag) => tag.trim()).filter(Boolean))].slice(0, 20);
    setValue(tags.join(', '));
    if (tags.join(',') !== entry.tags.join(',')) void onUpdate({ ...entry, tags });
  }} />;
}

function ReviewView({ entries, onUpdate, onClose }: { entries: NotebookEntry[]; onUpdate(entry: NotebookEntry): Promise<void>; onClose(): void }) {
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const current = entries[index];
  if (!current) return <div className="empty-state compact"><GraduationCap size={26} /><h1>暂无待复习内容</h1><button className="secondary-button" onClick={onClose}>返回单词本</button></div>;
  async function review(outcome: 'forgot' | 'hard' | 'remembered') {
    await onUpdate(applyReview(current, outcome));
    setIndex((value) => value + 1);
    setRevealed(false);
  }
  return <div className="content-stack review-view">
    <div className="review-header"><button className="icon-button" title="返回" onClick={onClose}><ArrowLeft size={18} /></button><div><strong>复习模式</strong><small>{index + 1} / {entries.length}</small></div></div>
    <section className="review-card"><span className="review-label">中文原文</span><p className="review-source">{current.sourceQuote}</p>{!revealed ? <button className="primary-button" onClick={() => setRevealed(true)}>显示英文</button> : <><span className="review-label">英文表达</span><p className="review-english">{current.english}</p><p className="review-context">{current.sourceSentence}</p><div className="review-actions"><button className="secondary-button" onClick={() => void review('forgot')}>忘记</button><button className="secondary-button" onClick={() => void review('hard')}>模糊</button><button className="primary-button" onClick={() => void review('remembered')}>记住</button></div></>}</section>
  </div>;
}

function formatReviewDate(timestamp: number): string {
  return new Intl.DateTimeFormat('zh-CN', { month: 'numeric', day: 'numeric' }).format(timestamp);
}

function NotebookAnalysis({ entry }: { entry: NotebookEntry }) {
  const analysis = entry.analysis!;
  return (
    <details className="notebook-analysis">
      <summary><ChevronRight className="analysis-chevron" size={15} /><span>查看分析结果</span>{entry.analysisTemplateName && <small>{entry.analysisTemplateName}</small>}</summary>
      <div className="analysis-history">
        {entry.analyzedText && <HistoryGroup title="当时选区"><p>{entry.analyzedText}</p></HistoryGroup>}
        {(entry.contextBefore || entry.contextAfter) && <HistoryGroup title="参考上下文">
          {entry.contextBefore && <p className="history-context">{entry.contextBefore}</p>}
          {entry.contextAfter && <p className="history-context">{entry.contextAfter}</p>}
        </HistoryGroup>}
        <HistoryGroup title="完整句子译文"><p className="history-translation">{analysis.naturalTranslation}</p></HistoryGroup>
        {analysis.selectedTranslation && <HistoryGroup title="选中内容译文"><p className="history-selected">{analysis.selectedTranslation}</p></HistoryGroup>}
        <HistoryGroup title="分析摘要"><p>{analysis.summary}</p></HistoryGroup>
        {analysis.phrases.length > 0 && <HistoryGroup title="语境表达">{analysis.phrases.map((item, index) => <HistoryItem key={`${item.sourceQuote}-${index}`} heading={`${item.sourceQuote} → ${item.english}`} detail={item.meaningZh} note={item.usageNote} />)}</HistoryGroup>}
        {analysis.keywords.length > 0 && <HistoryGroup title="关键词">{analysis.keywords.map((item, index) => <HistoryItem key={`${item.sourceTerm}-${index}`} heading={`${item.sourceTerm} → ${item.english}`} detail={item.explanation} />)}</HistoryGroup>}
        {analysis.structure.length > 0 && <HistoryGroup title="段落结构">{analysis.structure.map((item, index) => <HistoryItem key={`${item.sourceQuote}-${index}`} heading={item.role} detail={item.sourceQuote} note={item.logic} />)}</HistoryGroup>}
        {(analysis.grammar ?? []).length > 0 && <HistoryGroup title="语法要点">{analysis.grammar.map((item, index) => <HistoryItem key={`${item.sourceQuote}-${index}`} heading={item.pattern} detail={item.sourceQuote} note={item.explanation} />)}</HistoryGroup>}
        {(analysis.collocations ?? []).length > 0 && <HistoryGroup title="常用搭配">{analysis.collocations.map((item, index) => <HistoryItem key={`${item.sourceQuote}-${index}`} heading={`${item.sourceQuote} → ${item.english}`} detail={item.explanation} />)}</HistoryGroup>}
        {(analysis.examples ?? []).length > 0 && <HistoryGroup title="英文例句">{analysis.examples.map((item, index) => <HistoryItem key={`${item.phrase}-${index}`} heading={item.phrase} detail={item.sentence} note={item.translationZh} />)}</HistoryGroup>}
        {(analysis.pitfalls ?? []).length > 0 && <HistoryGroup title="易错点">{analysis.pitfalls.map((item, index) => <HistoryItem key={`${item.sourceQuote}-${index}`} heading={item.sourceQuote} detail={item.warning} note={`推荐：${item.betterExpression}`} />)}</HistoryGroup>}
      </div>
    </details>
  );
}

function HistoryGroup({ title, children }: { title: string; children: React.ReactNode }) {
  return <section className="history-group"><h3>{title}</h3>{children}</section>;
}

function HistoryItem({ heading, detail, note }: { heading: string; detail: string; note?: string }) {
  return <div className="history-item"><strong>{heading}</strong><p>{detail}</p>{note && <small>{note}</small>}</div>;
}

function notebookSearchText(entry: NotebookEntry): string {
  return [entry.english, entry.meaningZh, entry.sourceQuote, entry.sourceSentence, entry.usageNote, entry.pageTitle, entry.analyzedText, entry.contextBefore, entry.contextAfter, JSON.stringify(entry.analysis ?? '')]
    .filter((value): value is string => typeof value === 'string')
    .join('\n')
    .toLowerCase();
}

function notebookEntryLabel(entry: NotebookEntry): string {
  if (entry.kind === 'sentence') return '完整句子';
  if (entry.kind === 'selection') return '选中内容';
  return entry.meaningZh;
}

function activeAnalysisTemplateName(settings: Settings | null, templateId: string): string {
  return settings?.templates.find((template) => template.id === templateId)?.name || '默认模板';
}

function SettingsView({ initial, onSaved, onCancel }: { initial: Settings; onSaved(settings: Settings): void; onCancel(): void }) {
  const [draft, setDraft] = useState<Settings>(() => cloneSettings(initial));
  const [showKey, setShowKey] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [testing, setTesting] = useState(false);
  const [loadingModels, setLoadingModels] = useState(false);
  const [modelsByProfile, setModelsByProfile] = useState<Record<string, string[]>>({});
  const profile = activeProfile(draft);
  const availableModels = modelsByProfile[profile.id] ?? [];
  const template = draft.templates.find((item) => item.id === draft.defaultTemplateId) ?? draft.templates[0];

  function updatePreference<K extends 'cefr' | 'variant' | 'register'>(key: K, value: Settings[K]) {
    setDraft((current) => ({ ...current, [key]: value }));
  }

  function updateProfile<K extends keyof AIProfile>(key: K, value: AIProfile[K]) {
    setDraft((current) => ({
      ...current,
      profiles: current.profiles.map((item) => item.id === current.activeProfileId ? { ...item, [key]: value } : item)
    }));
  }

  function selectProfile(id: string) {
    setDraft((current) => ({ ...current, activeProfileId: id }));
    setError('');
    setStatus('');
  }

  function addProfile() {
    const next: AIProfile = {
      ...defaultProfile,
      id: crypto.randomUUID(),
      name: `配置 ${draft.profiles.length + 1}`
    };
    setDraft((current) => ({ ...current, activeProfileId: next.id, profiles: [...current.profiles, next] }));
    setError('');
    setStatus('');
  }

  function deleteProfile() {
    if (draft.profiles.length <= 1) return setError('至少保留一个 AI 配置');
    const remaining = draft.profiles.filter((item) => item.id !== draft.activeProfileId);
    setDraft((current) => ({ ...current, activeProfileId: remaining[0].id, profiles: remaining }));
    setError('');
    setStatus('');
  }

  function updateTemplate<K extends keyof AnalysisTemplate>(key: K, value: AnalysisTemplate[K]) {
    setDraft((current) => ({
      ...current,
      templates: current.templates.map((item) => item.id === template.id ? { ...item, [key]: value } : item)
    }));
  }

  function addTemplate() {
    const next: AnalysisTemplate = {
      id: crypto.randomUUID(),
      name: `模板 ${draft.templates.length + 1}`,
      modules: ['translation', 'phrases', 'keywords', 'structure'],
      extraInstructions: ''
    };
    setDraft((current) => ({ ...current, templates: [...current.templates, next], defaultTemplateId: next.id }));
    setError('');
    setStatus('');
  }

  function deleteTemplate() {
    if (draft.templates.length <= 1) return setError('至少保留一个分析模板');
    const remaining = draft.templates.filter((item) => item.id !== template.id);
    setDraft((current) => ({ ...current, templates: remaining, defaultTemplateId: current.defaultTemplateId === template.id ? remaining[0].id : current.defaultTemplateId }));
  }

  function toggleTemplateModule(module: AnalysisModule) {
    const modules = template.modules.includes(module)
      ? template.modules.filter((item) => item !== module)
      : [...template.modules, module];
    updateTemplate('modules', modules.length ? modules : ['translation']);
  }

  async function authorize(target: AIProfile): Promise<boolean> {
    const granted = await chrome.permissions.request({ origins: [permissionPattern(target.baseUrl)] });
    if (!granted) throw new Error('需要授权访问该 AI 接口域名');
    return true;
  }

  function normalizedProfile(target: AIProfile, requireModel: boolean): AIProfile {
    const next = {
      ...target,
      name: target.name.trim(),
      baseUrl: normalizeBaseUrl(target.baseUrl),
      apiKey: target.apiKey.trim(),
      model: target.model.trim()
    };
    if (!next.name) throw new Error('请填写配置名称');
    if (!next.apiKey) throw new Error('请填写 API Key');
    if (requireModel && !next.model) throw new Error('请选择或填写模型');
    return next;
  }

  async function fetchModelList() {
    setError('');
    setStatus('');
    setLoadingModels(true);
    try {
      const target = normalizedProfile(profile, false);
      await authorize(target);
      const response = await sendMessage<{ models: string[] }>({ type: 'FETCH_MODELS', payload: target });
      if (!response.ok) throw new Error(response.error);
      setModelsByProfile((current) => ({ ...current, [target.id]: response.models }));
      if (!target.model && response.models[0]) updateProfile('model', response.models[0]);
      setStatus(`已获取 ${response.models.length} 个模型`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setLoadingModels(false);
    }
  }

  async function test() {
    setError('');
    setStatus('');
    setTesting(true);
    try {
      const target = normalizedProfile(profile, true);
      await authorize(target);
      const response = await sendMessage<{ result: ConnectionTestResult }>({ type: 'TEST_CONNECTION', payload: target });
      if (!response.ok) throw new Error(response.error);
      const mode = response.result.jsonMode === 'json_schema' ? '严格 JSON Schema' : '提示词 JSON 兼容模式';
      setStatus(`${response.result.detail}。输出模式：${mode}。模型返回：${response.result.content}`);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    } finally {
      setTesting(false);
    }
  }

  async function persist() {
    setError('');
    try {
      const profiles = draft.profiles.map((item) => normalizedProfile(item, true));
      const origins = [...new Set(profiles.map((item) => permissionPattern(item.baseUrl)))];
      const granted = await chrome.permissions.request({ origins });
      if (!granted) throw new Error('需要授权访问已配置的 AI 接口域名');
      const next: Settings = { ...draft, profiles };
      await saveSettings(next);
      onSaved(next);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : String(caught));
    }
  }

  return (
    <div className="settings-view">
      <div className="page-title"><button className="icon-button" title="返回" onClick={onCancel}><ArrowLeft size={18} /></button><div><h1>AI 设置</h1><p>OpenAI 兼容接口</p></div></div>

      <div className="profile-toolbar">
        <label className="field profile-select"><span>当前配置</span><select value={draft.activeProfileId} onChange={(event) => selectProfile(event.target.value)}>{draft.profiles.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
        <button className="icon-button profile-action" title="新增配置" onClick={addProfile}><Plus size={17} /></button>
        <button className="icon-button profile-action" title="删除当前配置" disabled={draft.profiles.length <= 1} onClick={deleteProfile}><Trash2 size={16} /></button>
      </div>

      <label className="field"><span>配置名称</span><input value={profile.name} onChange={(event) => updateProfile('name', event.target.value)} placeholder="例如 OpenAI / DeepSeek" /></label>
      <label className="field"><span>Base URL</span><input value={profile.baseUrl} onChange={(event) => updateProfile('baseUrl', event.target.value)} placeholder="https://api.example.com/v1" /></label>
      <label className="field"><span>API Key</span><div className="input-with-action"><input type={showKey ? 'text' : 'password'} value={profile.apiKey} onChange={(event) => updateProfile('apiKey', event.target.value)} placeholder="sk-..." /><button className="icon-button small" type="button" title={showKey ? '隐藏' : '显示'} onClick={() => setShowKey(!showKey)}>{showKey ? <EyeOff size={16} /> : <Eye size={16} />}</button></div></label>

      <div className="model-header"><span>模型</span><button className="text-button" disabled={loadingModels} onClick={fetchModelList}>{loadingModels ? <LoaderCircle className="spin" size={14} /> : <RefreshCw size={14} />}获取模型</button></div>
      {availableModels.length > 0 && <label className="field"><span>从列表选择</span><select value={availableModels.includes(profile.model) ? profile.model : ''} onChange={(event) => event.target.value && updateProfile('model', event.target.value)}><option value="">选择模型</option>{availableModels.map((model) => <option value={model} key={model}>{model}</option>)}</select></label>}
      <label className="field"><span>{availableModels.length ? '或手动输入' : '模型名称'}</span><input value={profile.model} onChange={(event) => updateProfile('model', event.target.value)} placeholder="输入模型 ID" /></label>

      <div className="field-grid">
        <label className="field"><span>英语水平</span><select value={draft.cefr} onChange={(event) => updatePreference('cefr', event.target.value as Settings['cefr'])}>{['A2', 'B1', 'B2', 'C1', 'C2'].map((level) => <option key={level}>{level}</option>)}</select></label>
        <label className="field"><span>英语偏好</span><select value={draft.variant} onChange={(event) => updatePreference('variant', event.target.value as Settings['variant'])}><option value="american">美式</option><option value="british">英式</option></select></label>
      </div>
      <label className="field"><span>表达风格</span><select value={draft.register} onChange={(event) => updatePreference('register', event.target.value as Settings['register'])}><option value="casual">轻松口语</option><option value="neutral">中性自然</option><option value="formal">正式</option></select></label>

      <section className="template-settings">
        <div className="template-settings-heading"><div><strong>分析模板</strong><small>选择默认模板，并控制每次分析的内容</small></div><div className="template-actions"><button className="icon-button profile-action" title="新增模板" onClick={addTemplate}><Plus size={16} /></button><button className="icon-button profile-action" title="删除当前模板" disabled={draft.templates.length <= 1} onClick={deleteTemplate}><Trash2 size={15} /></button></div></div>
        <label className="field"><span>当前模板</span><select value={template.id} onChange={(event) => setDraft((current) => ({ ...current, defaultTemplateId: event.target.value }))}>{draft.templates.map((item) => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
        <label className="field"><span>模板名称</span><input value={template.name} onChange={(event) => updateTemplate('name', event.target.value)} placeholder="例如：技术文章学习" /></label>
        <div className="template-module-grid">{analysisModuleLabels.map(([module, label]) => <label className="module-toggle" key={module}><input type="checkbox" checked={template.modules.includes(module)} onChange={() => toggleTemplateModule(module)} /><span>{label}</span></label>)}</div>
        <label className="field"><span>额外要求</span><textarea value={template.extraInstructions} onChange={(event) => updateTemplate('extraInstructions', event.target.value)} placeholder="例如：重点解释软件工程中的动词搭配" rows={3} /></label>
      </section>
      <p className="privacy-note">Key 仅保存在本机 Chrome 中，不会同步或写入日志。</p>
      {error && <div className="error-banner">{error}</div>}
      {status && <div className="success-banner"><Check size={15} />{status}</div>}
      <div className="settings-actions"><button className="secondary-button" disabled={testing} onClick={test}>{testing ? <LoaderCircle className="spin" size={16} /> : <KeyRound size={16} />}测试模型</button><button className="primary-button" onClick={persist}>保存全部</button></div>
      <button className="danger-button" onClick={() => updateProfile('apiKey', '')}>清除当前 API Key</button>
    </div>
  );
}

function cloneSettings(settings: Settings): Settings {
  return { ...settings, profiles: settings.profiles.map((profile) => ({ ...profile })) };
}

function sentenceContaining(text: string, quote: string): string {
  return text.split(/(?<=[。！？!?])/).find((sentence) => sentence.includes(quote))?.trim() || text.trim();
}

function formatDuration(milliseconds: number): string {
  if (milliseconds < 1_000) return `${milliseconds} ms`;
  return `${(milliseconds / 1_000).toFixed(1)} 秒`;
}

function sendMessage<T = Record<string, never>>(message: RuntimeMessage): Promise<Response<T>> {
  return chrome.runtime.sendMessage(message) as Promise<Response<T>>;
}

async function sendTab<T = Record<string, never>>(tabId: number, message: RuntimeMessage): Promise<Response<T>> {
  try {
    return await chrome.tabs.sendMessage(tabId, message) as Response<T>;
  } catch {
    return { ok: false, error: '无法访问原网页，请重新选择文本' };
  }
}

createRoot(document.getElementById('root')!).render(<React.StrictMode><App /></React.StrictMode>);
