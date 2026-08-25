import React, { useEffect, useMemo, useState } from 'react';
import { createRoot } from 'react-dom/client';
import {
  ArrowLeft, BookMarked, BookmarkPlus, Check, ExternalLink, Eye, EyeOff,
  FileText, KeyRound, Languages, LoaderCircle, RotateCcw, Search, Settings as SettingsIcon,
  Plus, RefreshCw, Sparkles, Trash2, WandSparkles, X
} from 'lucide-react';
import { activeProfile, defaultProfile, defaultTemplate, getNotebook, getSettings, saveNotebook, saveSettings } from '../shared/storage';
import type { AIProfile, AnalysisModule, AnalysisResult, AnalysisSession, AnalysisTemplate, NotebookEntry, RuntimeMessage, SelectionContext, Settings } from '../shared/types';
import { normalizeBaseUrl, permissionPattern } from '../shared/url';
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
        setSelection(activeSelection);
        if (activeSelection && analysisResponse.ok && analysisResponse.analysis?.selection.snapshotId === activeSelection.snapshotId) {
          setAnalysis(analysisResponse.analysis.result);
        }
      });
    });
    const listener = (message: RuntimeMessage) => {
      if (message.type === 'SELECTION_UPDATED') {
        setSelection(message.payload);
        setAnalysis(null);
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
        setSelection(message.payload.selection);
        setAnalysis(message.payload.result);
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
    const response = await sendMessage<{ result: AnalysisResult }>({ type: 'ANALYZE', payload: { selection, templateId: templateId || undefined } });
    setLoading(false);
    if (!response.ok) {
      setError(response.error);
      return;
    }
    setAnalysis(response.result);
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
      payload: { snapshotId: selection.snapshotId, english: analysis.naturalTranslation }
    });
    if (!response.ok) return setError(response.error);
    setReplacementIds({ [-1]: response.replacementId as string });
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
      sourceSentence: sentenceContaining(selection.selectedText, phrase.sourceQuote),
      naturalTranslation: analysis.naturalTranslation,
      pageTitle: selection.pageTitle,
      pageUrl: selection.pageUrl,
      tags: [],
      createdAt: Date.now()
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
            onUndoAll={undoAll}
            onSavePhrase={savePhrase}
            onOpenSettings={() => setView('settings')}
            templates={settings?.templates ?? []}
            templateId={templateId}
            onTemplateChange={setTemplateId}
          />
        )}
        {view === 'notebook' && <NotebookView entries={notebook} onRemove={removeEntry} />}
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
  onUndoAll(): void;
  onSavePhrase(index: number): void;
  onOpenSettings(): void;
  templates: AnalysisTemplate[];
  templateId: string;
  onTemplateChange(id: string): void;
}

function AnalysisView(props: AnalysisViewProps) {
  const { selection, analysis, loading, error, replacementIds, notebook, templates, templateId } = props;
  const activeTemplate = templates.find((template) => template.id === templateId);
  const enabled = (module: AnalysisModule) => !activeTemplate || activeTemplate.modules.includes(module);
  if (!selection) {
    return <div className="empty-state"><Languages size={28} /><h1>尚未选择文本</h1><p>在网页中选择一段中文后开始。</p></div>;
  }

  return (
    <div className="content-stack">
      {!analysis && (
        <section className="selection-preview">
          <div className="section-heading"><FileText size={16} /><h1>待分析选区</h1></div>
          {selection.contextBefore && <p className="context-muted">{selection.contextBefore}</p>}
          <blockquote>{selection.selectedText}</blockquote>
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
            <div className="section-heading"><Languages size={16} /><h2>地道表达</h2><span className="section-count">{templates.find((item) => item.id === templateId)?.name ?? '默认模板'}</span></div>
            <p className="translation">{analysis.naturalTranslation}</p>
            <p className="summary">{analysis.summary}</p>
            <div className="analysis-template-inline"><select value={templateId} onChange={(event) => props.onTemplateChange(event.target.value)}>{templates.map((template) => <option value={template.id} key={template.id}>{template.name}</option>)}</select><button className="text-button" disabled={loading} onClick={props.onAnalyze}>{loading ? '分析中...' : '用此模板重分析'}</button></div>
            <div className="command-row">
              <button className="secondary-button" disabled={Object.keys(replacementIds).length > 0} onClick={props.onReplaceAll}><WandSparkles size={15} />替换整段</button>
              {Object.keys(replacementIds).length > 0 && <button className="secondary-button" onClick={props.onUndoAll}><RotateCcw size={15} />全部撤销</button>}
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
                        : <button className="text-button" disabled={!replaceable || Boolean(replacementIds[-1])} onClick={() => props.onReplacePhrase(index)}><WandSparkles size={14} />替换此处</button>}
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
        </>
      )}
    </div>
  );
}

function NotebookView({ entries, onRemove }: { entries: NotebookEntry[]; onRemove(id: string): void }) {
  const [query, setQuery] = useState('');
  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return normalized ? entries.filter((entry) => [entry.english, entry.meaningZh, entry.sourceQuote, entry.pageTitle].some((value) => value.toLowerCase().includes(normalized))) : entries;
  }, [entries, query]);

  return (
    <div className="content-stack">
      <div className="search-field"><Search size={16} /><input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="搜索表达或上下文" /></div>
      {!entries.length && <div className="empty-state compact"><BookMarked size={26} /><h1>单词本为空</h1></div>}
      <div className="notebook-list">
        {filtered.map((entry) => (
          <article className="notebook-item" key={entry.id}>
            <div className="notebook-heading"><div><strong>{entry.english}</strong><span>{entry.meaningZh}</span></div><button className="icon-button small" title="删除" onClick={() => onRemove(entry.id)}><Trash2 size={15} /></button></div>
            <p className="source-quote">{entry.sourceQuote}</p>
            <p>{entry.sourceSentence}</p>
            <p className="usage-note">{entry.usageNote}</p>
            <button className="source-link" onClick={() => chrome.tabs.create({ url: entry.pageUrl })}>{entry.pageTitle || new URL(entry.pageUrl).hostname}<ExternalLink size={13} /></button>
          </article>
        ))}
      </div>
    </div>
  );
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
      const response = await sendMessage<{ content: string }>({ type: 'TEST_CONNECTION', payload: target });
      if (!response.ok) throw new Error(response.error);
      setStatus(`模型返回成功：${response.content}`);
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
