import { beforeAll, describe, expect, it, vi } from 'vitest';
import type { AnalysisResult, RuntimeMessage, SelectionContext } from './shared/types';

type MessageListener = (message: RuntimeMessage, sender: unknown, sendResponse: (response: Record<string, unknown>) => void) => void;

let listener: MessageListener;
const runtimeSend = vi.fn();

beforeAll(async () => {
  const chromeMock = {
    runtime: {
      onMessage: {
        addListener(callback: MessageListener) { listener = callback; }
      },
      sendMessage: runtimeSend
    }
  };
  vi.stubGlobal('chrome', chromeMock);
  await import('./content');
});

describe('content selection replacement', () => {
  it('captures, replaces an exact phrase, and restores the original DOM', () => {
    document.body.innerHTML = '<p id="article">这个项目采用纯原生技术，实现零构建、零依赖。</p>';
    const text = document.getElementById('article')!.firstChild as Text;
    const range = document.createRange();
    range.setStart(text, 6);
    range.setEnd(text, text.data.length - 1);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));

    let captureResponse: Record<string, unknown> = {};
    listener({ type: 'CAPTURE_SELECTION' }, {}, (response) => { captureResponse = response; });
    expect(captureResponse.ok).toBe(true);
    const captured = runtimeSend.mock.calls.at(-1)?.[0] as { payload: Omit<SelectionContext, 'tabId'> };
    expect(captured.payload.sentenceText).toBe('这个项目采用纯原生技术，实现零构建、零依赖。');
    expect(captured.payload.sentenceText?.slice(captured.payload.selectionStart, captured.payload.selectionEnd)).toBe(captured.payload.selectedText);

    let replacementResponse: Record<string, unknown> = {};
    listener({
      type: 'REPLACE_PHRASE',
      payload: { snapshotId: captured.payload.snapshotId, sourceQuote: '零构建、零依赖', english: 'zero build steps and no dependencies', meaningZh: '无需构建流程或外部依赖' }
    }, {}, (response) => { replacementResponse = response; });
    expect(replacementResponse.ok).toBe(true);
    expect(document.body.textContent).toContain('zero build steps and no dependencies');
    const marker = document.querySelector<HTMLElement>('[data-english-learner-replacement]')!;
    expect(marker).not.toBeNull();
    expect(marker.style.cursor).toBe('pointer');
    expect(marker.title).toContain('点击恢复原文');

    listener({
      type: 'UNDO_REPLACEMENT',
      payload: { snapshotId: captured.payload.snapshotId }
    }, {}, () => undefined);
    expect(document.body.textContent).toBe('这个项目采用纯原生技术，实现零构建、零依赖。');

    let secondReplacement: Record<string, unknown> = {};
    listener({
      type: 'REPLACE_PHRASE',
      payload: { snapshotId: captured.payload.snapshotId, sourceQuote: '零构建、零依赖', english: 'no build step or dependencies', meaningZh: '无需构建或依赖' }
    }, {}, (response) => { secondReplacement = response; });
    expect(secondReplacement.ok).toBe(true);
    expect(document.body.textContent).toContain('no build step or dependencies');
  });

  it('captures the complete containing sentence and supports both replacement scopes', () => {
    const original = '文件管理器路径跳转: 跳转支持文件/目录、相对/绝对路径（限项目内），项目外路径给出明确提示（#a8a56611）';
    document.body.innerHTML = `<p id="sentence-scope">${original}</p>`;
    const text = document.getElementById('sentence-scope')!.firstChild as Text;
    const selected = '项目外路径给出明确提示';
    const selectedStart = text.data.indexOf(selected);
    const range = document.createRange();
    range.setStart(text, selectedStart);
    range.setEnd(text, selectedStart + selected.length);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));

    listener({ type: 'CAPTURE_SELECTION' }, {}, () => undefined);
    const captured = runtimeSend.mock.calls.at(-1)?.[0] as { payload: Omit<SelectionContext, 'tabId'> };
    expect(captured.payload.selectedText).toBe(selected);
    expect(captured.payload.sentenceText).toBe(original);
    expect(captured.payload.sentenceText?.slice(captured.payload.selectionStart, captured.payload.selectionEnd)).toBe(selected);

    listener({
      type: 'REPLACE_SENTENCE',
      payload: { snapshotId: captured.payload.snapshotId, english: 'File manager path navigation supports files and directories and clearly warns about paths outside the project.' }
    }, {}, () => undefined);
    expect(document.body.textContent).toBe('File manager path navigation supports files and directories and clearly warns about paths outside the project.');

    listener({
      type: 'UNDO_REPLACEMENT',
      payload: { snapshotId: captured.payload.snapshotId }
    }, {}, () => undefined);
    expect(document.body.textContent).toBe(original);

    listener({
      type: 'REPLACE_ALL',
      payload: { snapshotId: captured.payload.snapshotId, english: 'clearly warn about paths outside the project' }
    }, {}, () => undefined);
    expect(document.body.textContent).toBe(original.replace(selected, 'clearly warn about paths outside the project'));
  });

  it('restores a replacement when the translated text is clicked', () => {
    document.body.innerHTML = '<p id="article-click">支持结合上下文翻译。</p>';
    const text = document.getElementById('article-click')!.firstChild as Text;
    const range = document.createRange();
    range.selectNodeContents(text);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));

    listener({ type: 'CAPTURE_SELECTION' }, {}, () => undefined);
    const captured = runtimeSend.mock.calls.at(-1)?.[0] as { payload: Omit<SelectionContext, 'tabId'> };
    listener({
      type: 'REPLACE_PHRASE',
      payload: { snapshotId: captured.payload.snapshotId, sourceQuote: '结合上下文', english: 'use the surrounding context', meaningZh: '利用前后语境' }
    }, {}, () => undefined);

    document.querySelector<HTMLElement>('[data-english-learner-replacement]')!.click();

    expect(document.body.textContent).toBe('支持结合上下文翻译。');
    expect(runtimeSend.mock.calls.at(-1)?.[0]).toMatchObject({
      type: 'REPLACEMENT_RESTORED',
      payload: { snapshotId: captured.payload.snapshotId }
    });
  });

  it('offers immediate analysis in a lockable floating panel', async () => {
    document.body.innerHTML = '<p id="quick-article">这是一段需要结合语境理解的中文。</p>';
    const text = document.getElementById('quick-article')!.firstChild as Text;
    const range = document.createRange();
    range.selectNodeContents(text);
    const selection = window.getSelection()!;
    selection.removeAllRanges();
    selection.addRange(range);
    document.dispatchEvent(new Event('selectionchange'));

    const result: AnalysisResult = {
      naturalTranslation: 'This passage needs to be understood in context.',
      summary: 'A natural contextual translation.',
      phrases: [],
      keywords: [],
      structure: [],
      grammar: [],
      collocations: [],
      examples: [],
      pitfalls: []
    };
    let floatingPanelOpen = false;
    runtimeSend.mockImplementation((message: RuntimeMessage) => message.type === 'QUICK_ANALYZE'
      ? Promise.resolve({ ok: true, result })
      : message.type === 'TOGGLE_ANALYSIS_SIDEPANEL'
        ? Promise.resolve({ ok: true, open: floatingPanelOpen = !floatingPanelOpen })
      : undefined);

    document.dispatchEvent(new MouseEvent('mouseup', { bubbles: true }));
    await new Promise((resolve) => window.setTimeout(resolve, 30));
    const actionShadow = shadowRoots().find((shadow) => shadow.textContent?.includes('分析'))!;
    expect(actionShadow.textContent).toContain('添加');
    (Array.from(actionShadow.querySelectorAll('button')).find((button) => button.textContent === '分析') as HTMLButtonElement).click();
    await new Promise((resolve) => window.setTimeout(resolve, 0));

    let panelShadow = shadowRoots().find((shadow) => shadow.textContent?.includes('中文语境分析'))!;
    expect(panelShadow.textContent).toContain(result.naturalTranslation);
    const panelHost = Array.from(document.documentElement.children)
      .find((element) => element.shadowRoot === panelShadow) as HTMLElement;
    const initialLeft = panelHost.style.left;
    const header = panelShadow.querySelector<HTMLElement>('.header')!;
    header.dispatchEvent(pointerEvent('pointerdown', 100, 100));
    header.dispatchEvent(pointerEvent('pointermove', 160, 135));
    header.dispatchEvent(pointerEvent('pointerup', 160, 135));
    expect(panelHost.style.left).not.toBe(initialLeft);
    const movedLeft = panelHost.style.left;
    const sidePanelButton = Array.from(panelShadow.querySelectorAll('button')).find((button) => button.textContent === '打开侧边栏') as HTMLButtonElement;
    sidePanelButton.click();
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    panelShadow = shadowRoots().find((shadow) => shadow.textContent?.includes('中文语境分析'))!;
    expect(panelShadow.textContent).toContain('关闭侧边栏');
    (Array.from(panelShadow.querySelectorAll('button')).find((button) => button.textContent === '关闭侧边栏') as HTMLButtonElement).click();
    await new Promise((resolve) => window.setTimeout(resolve, 0));
    panelShadow = shadowRoots().find((shadow) => shadow.textContent?.includes('中文语境分析'))!;
    expect(panelShadow.textContent).toContain('打开侧边栏');
    (Array.from(panelShadow.querySelectorAll('button')).find((button) => button.textContent === '锁定') as HTMLButtonElement).click();
    expect(panelHost.style.left).toBe(movedLeft);
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(shadowRoots().some((shadow) => shadow.textContent?.includes('中文语境分析'))).toBe(true);

    panelShadow = shadowRoots().find((shadow) => shadow.textContent?.includes('中文语境分析'))!;
    (Array.from(panelShadow.querySelectorAll('button')).find((button) => button.textContent === '已锁定') as HTMLButtonElement).click();
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));
    expect(shadowRoots().some((shadow) => shadow.textContent?.includes('中文语境分析'))).toBe(false);
    runtimeSend.mockReset();
  });
});

function shadowRoots(): ShadowRoot[] {
  return Array.from(document.documentElement.querySelectorAll<HTMLElement>(':scope > *'))
    .map((element) => element.shadowRoot)
    .filter((shadow): shadow is ShadowRoot => Boolean(shadow));
}

function pointerEvent(type: string, clientX: number, clientY: number): PointerEvent {
  const event = new MouseEvent(type, { bubbles: true, composed: true, clientX, clientY }) as PointerEvent;
  Object.defineProperty(event, 'pointerId', { value: 1 });
  return event;
}
