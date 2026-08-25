import { describe, expect, it } from 'vitest';
import { filterAnalysisQuotes } from './analysis';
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
});
