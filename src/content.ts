import type { AnalysisResult, RuntimeMessage, SelectionContext } from './shared/types';

interface Snapshot {
  id: string;
  range: Range | null;
  startMarker: Comment | null;
  endMarker: Comment | null;
  originalText: string;
  sentenceRange: Range | null;
  sentenceStartMarker: Comment | null;
  sentenceEndMarker: Comment | null;
  sentenceText: string;
  replacements: Replacement[];
}

interface SentenceCapture {
  text: string;
  selectionStart: number;
  selectionEnd: number;
  range: Range;
}

interface Replacement {
  id: string;
  marker: HTMLElement;
  original: DocumentFragment;
}

interface FloatingAnalysisState {
  context: Omit<SelectionContext, 'tabId'>;
  anchor: { left: number; top: number; bottom: number };
  position?: { left: number; top: number };
  loading: boolean;
  result?: AnalysisResult;
  error?: string;
  actionError?: string;
  replacement?: { id: string; mode: 'sentence' | 'selection' };
}

(() => {
  const marker = '__englishLearnerLoaded';
  const scopedWindow = window as unknown as Window & Record<string, unknown>;
  if (scopedWindow[marker]) return;
  scopedWindow[marker] = true;

  const snapshots = new Map<string, Snapshot>();
  let actionHost: HTMLElement | null = null;
  let analysisHost: HTMLElement | null = null;
  let floatingAnalysis: FloatingAnalysisState | null = null;
  let analysisPinned = false;
  let sidePanelOpen = false;
  let sidePanelBusy = false;
  let lastRange: Range | null = null;

  document.addEventListener('selectionchange', () => {
    const selection = window.getSelection();
    if (selection?.rangeCount && selection.toString().trim()) lastRange = selection.getRangeAt(0).cloneRange();
  });
  document.addEventListener('mouseup', (event) => {
    const path = event.composedPath();
    if ((actionHost && path.includes(actionHost)) || (analysisHost && path.includes(analysisHost))) return;
    window.setTimeout(showSelectionAction, 20);
  });
  document.addEventListener('pointerdown', (event) => {
    if (!analysisHost || analysisPinned || event.composedPath().includes(analysisHost)) return;
    removeAnalysisPanel();
  }, true);
  document.addEventListener('keyup', (event) => {
    if (event.key.startsWith('Arrow') || event.key === 'Shift') window.setTimeout(showSelectionAction, 20);
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && analysisHost && !analysisPinned) removeAnalysisPanel();
  });

  chrome.runtime.onMessage.addListener((message: RuntimeMessage, _sender, sendResponse) => {
    if (message.type === 'CAPTURE_SELECTION') {
      const context = captureSelection(message.fallbackText);
      if (!context) {
        sendResponse({ ok: false, error: '请先选择一段中文' });
        return;
      }
      void sendRuntimeMessage({ type: 'SELECTION_CAPTURED', payload: context } satisfies RuntimeMessage).catch(() => undefined);
      sendResponse({ ok: true });
      return;
    }
    if (message.type === 'REPLACE_PHRASE') {
      sendResponse(replacePhrase(message.payload));
      return;
    }
    if (message.type === 'REPLACE_ALL') {
      sendResponse(replaceAll(message.payload));
      return;
    }
    if (message.type === 'REPLACE_SENTENCE') {
      sendResponse(replaceSentence(message.payload));
      return;
    }
    if (message.type === 'UNDO_REPLACEMENT') {
      sendResponse(undoReplacement(message.payload.snapshotId, message.payload.replacementId));
    }
  });

  function showSelectionAction(): void {
    removeAction();
    const selection = window.getSelection();
    if (!selection?.rangeCount || selection.isCollapsed || selection.toString().trim().length < 2) return;
    const range = selection.getRangeAt(0);
    if (!isAllowedRange(range)) return;
    lastRange = range.cloneRange();

    actionHost = document.createElement('div');
    actionHost.style.cssText = 'all:initial;position:absolute;z-index:2147483647;';
    const shadow = actionHost.attachShadow({ mode: 'open' });
    const toolbar = document.createElement('div');
    toolbar.style.cssText = 'all:initial;box-sizing:border-box;display:flex;align-items:center;gap:1px;padding:3px;border:1px solid #cfd4d7;border-radius:7px;background:#fff;box-shadow:0 5px 18px rgba(0,0,0,.2);font-family:system-ui,-apple-system,sans-serif;';
    const sidePanelButton = selectionActionButton('添加', false);
    const quickButton = selectionActionButton('分析', true);
    sidePanelButton.title = '添加到侧边栏';
    quickButton.title = '在悬浮窗中立即分析';
    sidePanelButton.addEventListener('mousedown', preserveSelection);
    quickButton.addEventListener('mousedown', preserveSelection);
    sidePanelButton.addEventListener('click', () => {
      const context = captureSelection();
      if (context) void sendRuntimeMessage({ type: 'SELECTION_CAPTURED', payload: context } satisfies RuntimeMessage).catch(() => undefined);
      removeAction();
    });
    quickButton.addEventListener('click', () => {
      const range = lastRange?.cloneRange();
      const rect = range ? rangeRect(range) : null;
      const context = captureSelection();
      removeAction();
      if (context && rect) void quickAnalyze(context, rect);
    });
    toolbar.append(sidePanelButton, quickButton);
    shadow.appendChild(toolbar);
    document.documentElement.appendChild(actionHost);
    const rect = rangeRect(range);
    actionHost.style.left = `${Math.max(8, Math.min(rect.left + window.scrollX, document.documentElement.scrollWidth - 224))}px`;
    actionHost.style.top = `${Math.max(8, rect.bottom + window.scrollY + 8)}px`;
  }

  function selectionActionButton(label: string, primary: boolean): HTMLButtonElement {
    const button = document.createElement('button');
    button.textContent = label;
    button.style.cssText = [
      'all:initial', 'box-sizing:border-box', 'display:inline-flex', 'align-items:center', 'justify-content:center', 'height:32px',
      'padding:0 11px', 'border:0', 'border-radius:5px', primary ? 'background:#176b4d' : 'background:#fff',
      primary ? 'color:#fff' : 'color:#303438', 'font:600 13px system-ui,-apple-system,sans-serif', 'cursor:pointer', 'white-space:nowrap'
    ].join(';');
    return button;
  }

  function preserveSelection(event: MouseEvent): void {
    event.preventDefault();
  }

  function rangeRect(range: Range): { left: number; top: number; bottom: number } {
    if (typeof range.getBoundingClientRect === 'function') return range.getBoundingClientRect();
    return { left: 8, top: 8, bottom: 8 };
  }

  function removeAction(): void {
    actionHost?.remove();
    actionHost = null;
  }

  async function quickAnalyze(context: Omit<SelectionContext, 'tabId'>, anchor: DOMRect | FloatingAnalysisState['anchor']): Promise<void> {
    const position = floatingAnalysis?.position;
    floatingAnalysis = {
      context,
      anchor: { left: anchor.left, top: anchor.top, bottom: anchor.bottom },
      position,
      loading: true
    };
    renderAnalysisPanel();
    try {
      const response = await sendRuntimeMessage({ type: 'QUICK_ANALYZE', payload: { selection: context } } satisfies RuntimeMessage) as
        | { ok: true; result: AnalysisResult }
        | { ok: false; error: string };
      if (!floatingAnalysis || floatingAnalysis.context.snapshotId !== context.snapshotId) return;
      floatingAnalysis = response.ok
        ? { ...floatingAnalysis, loading: false, result: response.result }
        : { ...floatingAnalysis, loading: false, error: response.error };
    } catch (error) {
      if (!floatingAnalysis || floatingAnalysis.context.snapshotId !== context.snapshotId) return;
      floatingAnalysis = { ...floatingAnalysis, loading: false, error: error instanceof Error ? error.message : String(error) };
    }
    renderAnalysisPanel();
  }

  function renderAnalysisPanel(): void {
    const state = floatingAnalysis;
    if (!state) return;
    if (!analysisHost) {
      analysisHost = document.createElement('div');
      analysisHost.style.cssText = 'all:initial;position:fixed;z-index:2147483647;width:min(400px,calc(100vw - 16px));';
      analysisHost.attachShadow({ mode: 'open' });
      document.documentElement.appendChild(analysisHost);
    }
    const shadow = analysisHost.shadowRoot!;
    shadow.replaceChildren(analysisPanelStyles(), buildAnalysisPanel(state));
    positionAnalysisPanel(state);
  }

  function analysisPanelStyles(): HTMLStyleElement {
    const style = document.createElement('style');
    style.textContent = `
      :host { color-scheme: light; }
      * { box-sizing: border-box; letter-spacing: 0; }
      .panel { width: 100%; max-height: min(560px, calc(100vh - 16px)); overflow: auto; border: 1px solid #cfd4d7; border-radius: 8px; background: #f7f8f8; color: #202427; box-shadow: 0 12px 34px rgba(0,0,0,.24); font: 13px/1.55 system-ui,-apple-system,"Segoe UI",sans-serif; }
      .header { position: sticky; top: 0; z-index: 1; display: flex; align-items: center; min-height: 43px; padding: 6px 8px 6px 12px; border-bottom: 1px solid #dfe2e5; background: #fff; cursor: move; user-select: none; touch-action: none; }
      .title { margin-right: auto; font-weight: 700; color: #202427; }
      button { min-height: 30px; border: 0; border-radius: 5px; padding: 0 8px; background: transparent; color: #596067; font: 600 12px system-ui,-apple-system,"Segoe UI",sans-serif; cursor: pointer; touch-action: auto; }
      button:hover { background: #eef1f1; color: #176b4d; }
      button:disabled { opacity: .55; cursor: wait; }
      button.active { background: #e4f2eb; color: #176b4d; }
      button.primary { background: #176b4d; color: #fff; }
      button.primary:hover { background: #105a40; color: #fff; }
      .body { display: flex; flex-direction: column; gap: 10px; padding: 12px; }
      .loading { min-height: 100px; display: grid; place-items: center; color: #626a70; }
      .loading span::before { content: ''; display: inline-block; width: 13px; height: 13px; margin-right: 8px; vertical-align: -2px; border: 2px solid #bfd7cc; border-top-color: #176b4d; border-radius: 50%; animation: spin .8s linear infinite; }
      @keyframes spin { to { transform: rotate(360deg); } }
      .error { padding: 11px; border: 1px solid #efc6c2; border-radius: 6px; background: #fff1f0; color: #92342d; overflow-wrap: anywhere; }
      section { padding: 11px; border: 1px solid #dfe2e5; border-radius: 7px; background: #fff; }
      h2 { margin: 0 0 7px; color: #176b4d; font-size: 12px; }
      p { margin: 0; overflow-wrap: anywhere; }
      .translation { color: #17211d; font: 16px/1.55 Georgia,"Times New Roman",serif; }
      .translation mark { padding: 1px 2px; border-radius: 2px; background: #bfe5d2; color: #123f30; }
      .translation-label { display: block; margin: 8px 0 3px; color: #7b8288; font-size: 10px; font-weight: 700; }
      .selected-translation { padding: 7px 8px; border-left: 3px solid #176b4d; background: #edf8f3; color: #176b4d; font-weight: 650; }
      .summary, .note, .source { margin-top: 6px; color: #697076; font-size: 12px; }
      .item { padding: 8px 0; border-top: 1px solid #eceeef; }
      .item:first-of-type { padding-top: 0; border-top: 0; }
      .pair { display: grid; grid-template-columns: minmax(0,.8fr) minmax(0,1.2fr); gap: 8px; }
      .pair span { color: #626a70; }
      .pair strong { color: #176b4d; overflow-wrap: anywhere; }
      .keyword { display: flex; align-items: baseline; gap: 7px; }
      .keyword strong { font-size: 12px; }
      .keyword span { color: #176b4d; font-weight: 650; }
      .footer { display: flex; justify-content: flex-end; gap: 7px; padding-top: 2px; }
    `;
    return style;
  }

  function buildAnalysisPanel(state: FloatingAnalysisState): HTMLElement {
    const panel = document.createElement('div');
    panel.className = 'panel';
    const header = document.createElement('div');
    header.className = 'header';
    const title = document.createElement('span');
    title.className = 'title';
    title.textContent = '中文语境分析';
    enablePanelDrag(header);
    const pin = panelButton(analysisPinned ? '已锁定' : '锁定', () => {
      analysisPinned = !analysisPinned;
      renderAnalysisPanel();
    });
    pin.classList.toggle('active', analysisPinned);
    pin.setAttribute('aria-pressed', String(analysisPinned));
    pin.title = analysisPinned ? '取消锁定悬浮窗' : '锁定悬浮窗';
    header.append(title, pin);
    if (state.result) {
      const sidePanel = panelButton(sidePanelBusy ? '处理中...' : sidePanelOpen ? '关闭侧边栏' : '打开侧边栏', () => void toggleAnalysisSidePanel());
      sidePanel.disabled = sidePanelBusy;
      sidePanel.title = sidePanelOpen ? '关闭侧边栏' : '在侧边栏查看';
      header.appendChild(sidePanel);
    }
    const close = panelButton('关闭', removeAnalysisPanel);
    close.title = '关闭悬浮窗';
    header.appendChild(close);
    panel.appendChild(header);

    const body = document.createElement('div');
    body.className = 'body';
    if (state.loading) {
      const loading = document.createElement('div');
      loading.className = 'loading';
      const label = document.createElement('span');
      label.textContent = '正在分析所选中文';
      loading.appendChild(label);
      body.appendChild(loading);
    } else if (state.error) {
      const error = document.createElement('div');
      error.className = 'error';
      error.textContent = state.error;
      body.appendChild(error);
      const footer = document.createElement('div');
      footer.className = 'footer';
      const retry = panelButton('重新分析', () => void quickAnalyze(state.context, state.anchor));
      retry.className = 'primary';
      footer.appendChild(retry);
      body.appendChild(footer);
    } else if (state.result) {
      body.appendChild(resultSection('地道表达', (section) => {
        appendText(section, '完整句子', 'translation-label', 'span');
        appendHighlightedTranslation(section, state.result!.naturalTranslation, state.result!.selectedTranslation);
        appendText(section, '选中内容', 'translation-label', 'span');
        appendText(section, state.result!.selectedTranslation || state.result!.naturalTranslation, 'selected-translation');
        appendText(section, state.result!.summary, 'summary');
      }));
      if (state.result.phrases.length) body.appendChild(resultSection('语境表达', (section) => {
        state.result!.phrases.forEach((phrase) => {
          const item = document.createElement('div');
          item.className = 'item';
          const pair = document.createElement('div');
          pair.className = 'pair';
          appendText(pair, phrase.sourceQuote, 'source', 'span');
          appendText(pair, phrase.english, '', 'strong');
          item.appendChild(pair);
          appendText(item, phrase.meaningZh, 'note');
          appendText(item, phrase.usageNote, 'note');
          section.appendChild(item);
        });
      }));
      if (state.result.keywords.length) body.appendChild(resultSection('关键词', (section) => {
        state.result!.keywords.forEach((keyword) => {
          const item = document.createElement('div');
          item.className = 'item';
          const pair = document.createElement('div');
          pair.className = 'keyword';
          appendText(pair, keyword.sourceTerm, '', 'strong');
          appendText(pair, keyword.english, '', 'span');
          item.appendChild(pair);
          appendText(item, keyword.explanation, 'note');
          section.appendChild(item);
        });
      }));
      if (state.result.structure.length) body.appendChild(resultSection('段落结构', (section) => {
        state.result!.structure.forEach((structure) => {
          const item = document.createElement('div');
          item.className = 'item';
          appendText(item, structure.role, '', 'strong');
          appendText(item, structure.sourceQuote, 'source');
          appendText(item, structure.logic, 'note');
          section.appendChild(item);
        });
      }));
      if ((state.result.grammar ?? []).length) body.appendChild(resultSection('语法要点', (section) => {
        (state.result!.grammar ?? []).forEach((item) => appendLearningItem(section, item.pattern, item.sourceQuote, item.explanation));
      }));
      if ((state.result.collocations ?? []).length) body.appendChild(resultSection('常用搭配', (section) => {
        (state.result!.collocations ?? []).forEach((item) => appendLearningItem(section, item.sourceQuote, item.english, item.explanation));
      }));
      if ((state.result.examples ?? []).length) body.appendChild(resultSection('英文例句', (section) => {
        (state.result!.examples ?? []).forEach((item) => appendLearningItem(section, item.phrase, item.sentence, item.translationZh));
      }));
      if ((state.result.pitfalls ?? []).length) body.appendChild(resultSection('易错点', (section) => {
        (state.result!.pitfalls ?? []).forEach((item) => appendLearningItem(section, item.sourceQuote, item.warning, `推荐：${item.betterExpression}`));
      }));
      if (state.actionError) {
        const error = document.createElement('div');
        error.className = 'error';
        error.textContent = state.actionError;
        body.appendChild(error);
      }
      const footer = document.createElement('div');
      footer.className = 'footer';
      if (state.replacement) {
        footer.appendChild(panelButton('撤销替换', () => undoFloatingReplacement(state.replacement!.id)));
      } else {
        footer.append(
          panelButton('替换完整句子', () => replaceFromFloating('sentence')),
          panelButton('替换选中内容', () => replaceFromFloating('selection'))
        );
      }
      body.appendChild(footer);
    }
    panel.appendChild(body);
    return panel;
  }

  function panelButton(label: string, action: () => void): HTMLButtonElement {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = label;
    button.addEventListener('click', action);
    return button;
  }

  function resultSection(title: string, fill: (section: HTMLElement) => void): HTMLElement {
    const section = document.createElement('section');
    const heading = document.createElement('h2');
    heading.textContent = title;
    section.appendChild(heading);
    fill(section);
    return section;
  }

  function appendText(parent: HTMLElement, text: string, className = '', tag: 'p' | 'span' | 'strong' = 'p'): void {
    const element = document.createElement(tag);
    element.className = className;
    element.textContent = text;
    parent.appendChild(element);
  }

  function appendHighlightedTranslation(parent: HTMLElement, full: string, selected?: string): void {
    const paragraph = document.createElement('p');
    paragraph.className = 'translation';
    const exactIndex = selected ? full.indexOf(selected) : -1;
    const index = exactIndex >= 0 || !selected ? exactIndex : full.toLocaleLowerCase().indexOf(selected.toLocaleLowerCase());
    if (!selected || index < 0) {
      paragraph.textContent = full;
    } else {
      paragraph.append(full.slice(0, index));
      const mark = document.createElement('mark');
      mark.textContent = full.slice(index, index + selected.length);
      paragraph.append(mark, full.slice(index + selected.length));
    }
    parent.appendChild(paragraph);
  }

  function replaceFromFloating(mode: 'sentence' | 'selection'): void {
    const state = floatingAnalysis;
    if (!state?.result) return;
    const response = mode === 'sentence'
      ? replaceSentence({ snapshotId: state.context.snapshotId, english: state.result.naturalTranslation })
      : replaceAll({ snapshotId: state.context.snapshotId, english: state.result.selectedTranslation || state.result.naturalTranslation });
    floatingAnalysis = response.ok
      ? { ...state, actionError: undefined, replacement: { id: response.replacementId, mode } }
      : { ...state, actionError: response.error };
    renderAnalysisPanel();
  }

  function undoFloatingReplacement(replacementId: string): void {
    const state = floatingAnalysis;
    if (!state) return;
    const response = undoReplacement(state.context.snapshotId, replacementId);
    floatingAnalysis = response.ok
      ? { ...state, actionError: undefined, replacement: undefined }
      : { ...state, actionError: response.error };
    renderAnalysisPanel();
  }

  function appendLearningItem(parent: HTMLElement, heading: string, detail: string, note: string): void {
    const item = document.createElement('div');
    item.className = 'item';
    appendText(item, heading, '', 'strong');
    appendText(item, detail, 'source');
    appendText(item, note, 'note');
    parent.appendChild(item);
  }

  function positionAnalysisPanel(state: FloatingAnalysisState): void {
    if (!analysisHost) return;
    const width = Math.min(400, window.innerWidth - 16);
    if (state.position) {
      analysisHost.style.left = `${clamp(state.position.left, 8, window.innerWidth - width - 8)}px`;
      analysisHost.style.top = `${clamp(state.position.top, 8, window.innerHeight - 48)}px`;
      return;
    }
    const left = Math.max(8, Math.min(state.anchor.left, window.innerWidth - width - 8));
    const estimatedHeight = Math.min(560, window.innerHeight - 16);
    const below = state.anchor.bottom + 10;
    const top = below + estimatedHeight <= window.innerHeight - 8
      ? below
      : Math.max(8, state.anchor.top - estimatedHeight - 10);
    analysisHost.style.left = `${left}px`;
    analysisHost.style.top = `${top}px`;
  }

  function enablePanelDrag(header: HTMLElement): void {
    let drag: { pointerId: number; x: number; y: number; left: number; top: number } | null = null;
    header.addEventListener('pointerdown', (event) => {
      if ((event.target as Element | null)?.closest('button') || !analysisHost) return;
      drag = {
        pointerId: event.pointerId,
        x: event.clientX,
        y: event.clientY,
        left: Number.parseFloat(analysisHost.style.left) || 0,
        top: Number.parseFloat(analysisHost.style.top) || 0
      };
      header.setPointerCapture?.(event.pointerId);
      event.preventDefault();
    });
    header.addEventListener('pointermove', (event) => {
      if (!drag || event.pointerId !== drag.pointerId || !analysisHost) return;
      const width = Math.min(400, window.innerWidth - 16);
      const panel = analysisHost.shadowRoot?.querySelector<HTMLElement>('.panel');
      const height = panel?.getBoundingClientRect().height || 48;
      const left = clamp(drag.left + event.clientX - drag.x, 8, window.innerWidth - width - 8);
      const top = clamp(drag.top + event.clientY - drag.y, 8, window.innerHeight - height - 8);
      analysisHost.style.left = `${left}px`;
      analysisHost.style.top = `${top}px`;
      if (floatingAnalysis) floatingAnalysis = { ...floatingAnalysis, position: { left, top } };
    });
    const endDrag = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) return;
      header.releasePointerCapture?.(event.pointerId);
      drag = null;
    };
    header.addEventListener('pointerup', endDrag);
    header.addEventListener('pointercancel', endDrag);
  }

  function clamp(value: number, minimum: number, maximum: number): number {
    return Math.max(minimum, Math.min(value, Math.max(minimum, maximum)));
  }

  async function toggleAnalysisSidePanel(): Promise<void> {
    if (sidePanelBusy) return;
    sidePanelBusy = true;
    renderAnalysisPanel();
    try {
      const response = await sendRuntimeMessage({ type: 'TOGGLE_ANALYSIS_SIDEPANEL' } satisfies RuntimeMessage) as
        | { ok: true; open: boolean }
        | { ok: false; error: string };
      if (response.ok) {
        sidePanelOpen = response.open;
        renderAnalysisPanel();
      }
    } catch {
      // The result remains available in the floating panel if the side panel cannot open.
    } finally {
      sidePanelBusy = false;
      renderAnalysisPanel();
    }
  }

  function removeAnalysisPanel(): void {
    analysisHost?.remove();
    analysisHost = null;
    floatingAnalysis = null;
    analysisPinned = false;
  }

  function captureSelection(fallbackText?: string): Omit<SelectionContext, 'tabId'> | null {
    const selection = window.getSelection();
    const activeRange = selection?.rangeCount && selection.toString().trim()
      ? selection.getRangeAt(0).cloneRange()
      : lastRange?.cloneRange() ?? null;
    const selectedText = (activeRange?.toString() || fallbackText || '').trim();
    if (selectedText.length < 2) return null;
    const snapshotId = crypto.randomUUID();
    const context = activeRange ? adjacentContext(activeRange) : { before: '', after: '' };
    const sentence = activeRange ? enclosingSentence(activeRange, selectedText) : null;
    const stableSentence = sentence ? stabilizeRange(sentence.range, 'sentence') : null;
    const stableSelection = activeRange ? stabilizeRange(activeRange, 'selection') : null;
    snapshots.set(snapshotId, {
      id: snapshotId,
      range: stableSelection?.range ?? null,
      startMarker: stableSelection?.startMarker ?? null,
      endMarker: stableSelection?.endMarker ?? null,
      originalText: selectedText,
      sentenceRange: stableSentence?.range ?? null,
      sentenceStartMarker: stableSentence?.startMarker ?? null,
      sentenceEndMarker: stableSentence?.endMarker ?? null,
      sentenceText: sentence?.text ?? selectedText,
      replacements: []
    });
    return {
      snapshotId,
      selectedText,
      sentenceText: sentence?.text ?? selectedText,
      selectionStart: sentence?.selectionStart ?? 0,
      selectionEnd: sentence?.selectionEnd ?? selectedText.length,
      contextBefore: context.before.slice(0, 2_000),
      contextAfter: context.after.slice(0, 2_000),
      pageTitle: document.title,
      pageUrl: location.href,
      capturedAt: Date.now()
    };
  }

  function enclosingSentence(range: Range, selectedText: string): SentenceCapture | null {
    const startElement = parentElement(range.startContainer);
    const endElement = parentElement(range.endContainer);
    const selector = 'h1,h2,h3,h4,p,li,blockquote,td,th,figcaption,[role="listitem"],[role="paragraph"],div';
    const startBlock = startElement?.closest<HTMLElement>(selector);
    const endBlock = endElement?.closest<HTMLElement>(selector);
    if (!startBlock || startBlock !== endBlock) return null;

    const blockRange = document.createRange();
    blockRange.selectNodeContents(startBlock);
    const blockText = blockRange.toString();
    const prefix = blockRange.cloneRange();
    prefix.setEnd(range.startContainer, range.startOffset);
    const rawSelection = range.toString();
    const leadingWhitespace = rawSelection.length - rawSelection.trimStart().length;
    const selectionStartInBlock = prefix.toString().length + leadingWhitespace;
    const selectionEndInBlock = selectionStartInBlock + selectedText.length;

    let sentenceStart = 0;
    let sentenceEnd = blockText.length;
    const terminators = /[。！？!?；;\n]/g;
    let match: RegExpExecArray | null;
    while ((match = terminators.exec(blockText))) {
      if (match.index < selectionStartInBlock) sentenceStart = match.index + match[0].length;
      if (match.index + match[0].length >= selectionEndInBlock) {
        sentenceEnd = match.index + match[0].length;
        break;
      }
    }
    while (sentenceStart < sentenceEnd && /\s/.test(blockText[sentenceStart])) sentenceStart += 1;
    while (sentenceEnd > sentenceStart && /\s/.test(blockText[sentenceEnd - 1])) sentenceEnd -= 1;
    const sentenceRange = rangeFromTextOffsets(startBlock, sentenceStart, sentenceEnd);
    if (!sentenceRange) return null;
    const text = blockText.slice(sentenceStart, sentenceEnd);
    const selectionStart = selectionStartInBlock - sentenceStart;
    const selectionEnd = selectionEndInBlock - sentenceStart;
    if (text.slice(selectionStart, selectionEnd) !== selectedText) return null;
    return { text, selectionStart, selectionEnd, range: sentenceRange };
  }

  function rangeFromTextOffsets(root: HTMLElement, start: number, end: number): Range | null {
    const nodes: Text[] = [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    let current: Node | null;
    while ((current = walker.nextNode())) nodes.push(current as Text);
    const startPoint = textPointAtOffset(nodes, start);
    const endPoint = textPointAtOffset(nodes, end);
    if (!startPoint || !endPoint) return null;
    const range = document.createRange();
    range.setStart(startPoint.node, startPoint.offset);
    range.setEnd(endPoint.node, endPoint.offset);
    return range;
  }

  function textPointAtOffset(nodes: Text[], offset: number): { node: Text; offset: number } | null {
    let cursor = 0;
    for (const node of nodes) {
      const next = cursor + node.data.length;
      if (offset <= next) return { node, offset: Math.max(0, offset - cursor) };
      cursor = next;
    }
    const last = nodes.at(-1);
    return last && offset === cursor ? { node: last, offset: last.data.length } : null;
  }

  function adjacentContext(range: Range): { before: string; after: string } {
    const blocks = Array.from(document.querySelectorAll<HTMLElement>('h1,h2,h3,h4,p,li,blockquote'))
      .filter((element) => (element.innerText || '').trim().length > 0);
    const startElement = parentElement(range.startContainer);
    const endElement = parentElement(range.endContainer);
    const startBlock = startElement?.closest<HTMLElement>('h1,h2,h3,h4,p,li,blockquote');
    const endBlock = endElement?.closest<HTMLElement>('h1,h2,h3,h4,p,li,blockquote');
    const startIndex = startBlock ? blocks.indexOf(startBlock) : -1;
    const endIndex = endBlock ? blocks.indexOf(endBlock) : startIndex;
    return {
      before: startIndex > 0 ? blocks[startIndex - 1].innerText.trim() : '',
      after: endIndex >= 0 && endIndex + 1 < blocks.length ? blocks[endIndex + 1].innerText.trim() : ''
    };
  }

  function replacePhrase(payload: { snapshotId: string; sourceQuote: string; english: string; meaningZh: string }) {
    const snapshot = snapshots.get(payload.snapshotId);
    const range = snapshot ? currentSnapshotRange(snapshot) : null;
    if (!snapshot || !range) return failure('原网页内容已变化，请重新选择');
    const boundaries = findQuoteBoundaries(range, payload.sourceQuote);
    if (!boundaries) return failure('原文中找不到可安全替换的对应片段');
    const replacementRange = document.createRange();
    replacementRange.setStart(boundaries.startNode, boundaries.startOffset);
    replacementRange.setEnd(boundaries.endNode, boundaries.endOffset);
    return applyReplacement(snapshot, replacementRange, payload.english, `${payload.sourceQuote} · ${payload.meaningZh}`);
  }

  function replaceAll(payload: { snapshotId: string; english: string }) {
    const snapshot = snapshots.get(payload.snapshotId);
    const range = snapshot ? currentSnapshotRange(snapshot) : null;
    if (!snapshot || !range) return failure('原网页内容已变化，请重新选择');
    if (snapshot.replacements.length) return failure('请先撤销局部替换，再替换整段');
    if (range.toString().trim() !== snapshot.originalText) return failure('原网页内容已变化，请重新选择');
    return applyReplacement(snapshot, range, payload.english, snapshot.originalText);
  }

  function replaceSentence(payload: { snapshotId: string; english: string }) {
    const snapshot = snapshots.get(payload.snapshotId);
    const range = snapshot ? currentSentenceRange(snapshot) : null;
    if (!snapshot || !range) return failure('原网页内容已变化，请重新选择');
    if (snapshot.replacements.length) return failure('请先撤销已有替换，再替换完整句子');
    if (range.toString().trim() !== snapshot.sentenceText) return failure('原网页内容已变化，请重新选择');
    return applyReplacement(snapshot, range, payload.english, snapshot.sentenceText);
  }

  function applyReplacement(snapshot: Snapshot, range: Range, text: string, title: string) {
    const original = range.extractContents();
    const marker = document.createElement('span');
    const id = crypto.randomUUID();
    marker.dataset.englishLearnerReplacement = id;
    marker.textContent = text;
    marker.title = `${title}\n点击恢复原文`;
    marker.tabIndex = 0;
    marker.setAttribute('role', 'button');
    marker.setAttribute('aria-label', `${title}。点击恢复原文`);
    marker.style.cssText = 'border-bottom:2px solid #176b4d;background:#e9f6f0;color:inherit;cursor:pointer;padding:0 1px;';
    range.insertNode(marker);
    const replacement = { id, marker, original };
    snapshot.replacements.push(replacement);
    marker.addEventListener('click', (event) => {
      event.preventDefault();
      event.stopPropagation();
      restoreFromPage(snapshot, replacement);
    });
    marker.addEventListener('keydown', (event) => {
      if (event.key !== 'Enter' && event.key !== ' ') return;
      event.preventDefault();
      event.stopPropagation();
      restoreFromPage(snapshot, replacement);
    });
    return { ok: true as const, replacementId: id };
  }

  function restoreFromPage(snapshot: Snapshot, replacement: Replacement): void {
    if (!replacement.marker.isConnected) return;
    replacement.marker.replaceWith(replacement.original);
    snapshot.replacements = snapshot.replacements.filter((item) => item.id !== replacement.id);
    if (floatingAnalysis?.context.snapshotId === snapshot.id && floatingAnalysis.replacement?.id === replacement.id) {
      floatingAnalysis = { ...floatingAnalysis, replacement: undefined, actionError: undefined };
      renderAnalysisPanel();
    }
    Promise.resolve(sendRuntimeMessage({
      type: 'REPLACEMENT_RESTORED',
      payload: { snapshotId: snapshot.id, replacementId: replacement.id }
    } satisfies RuntimeMessage)).catch(() => undefined);
  }

  function undoReplacement(snapshotId: string, replacementId?: string) {
    const snapshot = snapshots.get(snapshotId);
    if (!snapshot) return failure('没有可撤销的替换');
    const targets = replacementId
      ? snapshot.replacements.filter((item) => item.id === replacementId)
      : [...snapshot.replacements].reverse();
    for (const replacement of targets) {
      if (replacement.marker.isConnected) replacement.marker.replaceWith(replacement.original);
      snapshot.replacements = snapshot.replacements.filter((item) => item.id !== replacement.id);
    }
    return { ok: true as const };
  }

  function stabilizeRange(range: Range, scope: 'selection' | 'sentence'): { range: Range; startMarker: Comment; endMarker: Comment } {
    const startMarker = document.createComment(`englishLearner:${scope}:start`);
    const endMarker = document.createComment(`englishLearner:${scope}:end`);
    const end = range.cloneRange();
    end.collapse(false);
    end.insertNode(endMarker);
    const start = range.cloneRange();
    start.collapse(true);
    start.insertNode(startMarker);
    const stable = document.createRange();
    stable.setStartAfter(startMarker);
    stable.setEndBefore(endMarker);
    return { range: stable, startMarker, endMarker };
  }

  function currentSnapshotRange(snapshot: Snapshot): Range | null {
    if (snapshot.startMarker?.isConnected && snapshot.endMarker?.isConnected) {
      const range = document.createRange();
      range.setStartAfter(snapshot.startMarker);
      range.setEndBefore(snapshot.endMarker);
      return range;
    }
    return snapshot.range?.commonAncestorContainer.isConnected ? snapshot.range.cloneRange() : null;
  }

  function currentSentenceRange(snapshot: Snapshot): Range | null {
    if (snapshot.sentenceStartMarker?.isConnected && snapshot.sentenceEndMarker?.isConnected) {
      const range = document.createRange();
      range.setStartAfter(snapshot.sentenceStartMarker);
      range.setEndBefore(snapshot.sentenceEndMarker);
      return range;
    }
    return snapshot.sentenceRange?.commonAncestorContainer.isConnected ? snapshot.sentenceRange.cloneRange() : null;
  }

  function findQuoteBoundaries(range: Range, quote: string) {
    const textNodes = selectedTextNodes(range);
    const joined = textNodes.map((item) => item.text).join('');
    const index = joined.indexOf(quote);
    if (index < 0) return null;
    const endIndex = index + quote.length;
    let cursor = 0;
    let start: { node: Text; offset: number } | null = null;
    let end: { node: Text; offset: number } | null = null;
    for (const item of textNodes) {
      const next = cursor + item.text.length;
      if (!start && index >= cursor && index <= next) start = { node: item.node, offset: item.start + index - cursor };
      if (endIndex >= cursor && endIndex <= next) {
        end = { node: item.node, offset: item.start + endIndex - cursor };
        break;
      }
      cursor = next;
    }
    return start && end ? { startNode: start.node, startOffset: start.offset, endNode: end.node, endOffset: end.offset } : null;
  }

  function selectedTextNodes(range: Range): Array<{ node: Text; start: number; text: string }> {
    const root = range.commonAncestorContainer.nodeType === Node.TEXT_NODE
      ? range.commonAncestorContainer.parentNode
      : range.commonAncestorContainer;
    if (!root) return [];
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
    const items: Array<{ node: Text; start: number; text: string }> = [];
    let current: Node | null;
    while ((current = walker.nextNode())) {
      const node = current as Text;
      if (!range.intersectsNode(node) || node.parentElement?.closest('[data-english-learner-replacement]')) continue;
      const start = node === range.startContainer ? range.startOffset : 0;
      const end = node === range.endContainer ? range.endOffset : node.data.length;
      if (end > start) items.push({ node, start, text: node.data.slice(start, end) });
    }
    return items;
  }

  function isAllowedRange(range: Range): boolean {
    const element = parentElement(range.commonAncestorContainer);
    return Boolean(element && !element.closest('input,textarea,select,script,style,pre,code,[contenteditable="true"]'));
  }

  function parentElement(node: Node): Element | null {
    return node.nodeType === Node.ELEMENT_NODE ? node as Element : node.parentElement;
  }

  function failure(error: string) {
    return { ok: false as const, error };
  }

  function sendRuntimeMessage(message: RuntimeMessage): Promise<unknown> {
    if (typeof chrome === 'undefined' || !chrome.runtime?.sendMessage) {
      return Promise.reject(new Error('扩展连接已失效，请重新加载扩展并刷新网页'));
    }
    return Promise.resolve(chrome.runtime.sendMessage(message));
  }
})();
