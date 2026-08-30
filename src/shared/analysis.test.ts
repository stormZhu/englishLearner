import { describe, expect, it } from 'vitest';
import { filterAnalysisQuotes, normalizeAnalysisResult, parseModelJson } from './analysis';
import type { AnalysisResult } from './types';

describe('analysis scope protection', () => {
  it('removes source references that come from surrounding context', () => {
    const result: AnalysisResult = {
      naturalTranslation: 'Selected translation',
      summary: 'Summary',
      phrases: [
        { sourceQuote: '选中内容', english: 'selected content', meaningZh: '当前选区', usageNote: 'scope' },
        { sourceQuote: '上下文内容', english: 'context content', meaningZh: '越界', usageNote: 'remove' }
      ],
      keywords: [{ sourceTerm: '上下文内容', english: 'context', explanation: 'remove' }],
      structure: [{ sourceQuote: '选中内容', role: '主句', logic: 'keep' }],
      grammar: [{ sourceQuote: '上下文内容', pattern: 'pattern', explanation: 'remove' }],
      collocations: [{ sourceQuote: '选中内容', english: 'selected content', explanation: 'keep' }],
      examples: [{ phrase: '上下文内容', sentence: 'Context content.', translationZh: 'remove' }],
      pitfalls: [{ sourceQuote: '选中内容', warning: 'keep', betterExpression: 'selected content' }]
    };

    const scoped = filterAnalysisQuotes(result, '这是选中内容。', ['phrases', 'keywords', 'structure', 'grammar', 'collocations', 'examples', 'pitfalls']);
    expect(scoped.phrases).toHaveLength(1);
    expect(scoped.keywords).toHaveLength(0);
    expect(scoped.structure).toHaveLength(1);
    expect(scoped.grammar).toHaveLength(0);
    expect(scoped.collocations).toHaveLength(1);
    expect(scoped.examples).toHaveLength(0);
    expect(scoped.pitfalls).toHaveLength(1);
  });

  it('accepts harmless whitespace and punctuation differences in model quotes', () => {
    const result: AnalysisResult = {
      naturalTranslation: 'translation', summary: 'summary',
      phrases: [{ sourceQuote: '项目外路径给出明确提示。', english: 'give a clear prompt for paths outside the project', meaningZh: '说明', usageNote: '语境' }],
      keywords: [], structure: [], grammar: [], collocations: [], examples: [], pitfalls: []
    };
    const scoped = filterAnalysisQuotes(result, '项目外路径给出明确提示', ['phrases']);
    expect(scoped.phrases).toHaveLength(1);
  });
});

describe('model response compatibility', () => {
  it('extracts JSON from Gemini-style fenced or prefixed output', () => {
    expect(parseModelJson('Here is the result:\n```json\n{"summary":"说明"}\n```')).toEqual({ summary: '说明' });
  });

  it('normalizes a nested partial analysis without rejecting the whole response', () => {
    const normalized = normalizeAnalysisResult({
      analysis: {
        summary: '说明',
        phrases: [{ sourceQuote: '完整语境', english: 'full context' }],
        keywords: [{ sourceTerm: '无英文，应丢弃' }]
      }
    }, ['phrases', 'keywords']);

    expect(normalized.summary).toBe('说明');
    expect(normalized.phrases).toEqual([{
      sourceQuote: '完整语境',
      english: 'full context',
      meaningZh: '暂无释义',
      usageNote: '结合当前语境理解。'
    }]);
    expect(normalized.keywords).toEqual([]);
  });
});
