import type { AnalysisModule, AnalysisResult } from './types';

export function parseModelJson(raw: string): unknown {
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  const candidates = [cleaned];
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace >= 0 && lastBrace > firstBrace) candidates.push(cleaned.slice(firstBrace, lastBrace + 1));
  for (const candidate of [...new Set(candidates)]) {
    try {
      const parsed = JSON.parse(candidate);
      if (typeof parsed === 'string') return JSON.parse(parsed);
      return parsed;
    } catch {
      // Try the next candidate.
    }
  }
  throw new Error('模型返回的内容不是有效 JSON');
}

export function normalizeAnalysisResult(value: unknown, modules: AnalysisModule[]): AnalysisResult {
  const top = asRecord(value);
  const nestedAnalysis = asRecord(top.analysis);
  const nestedResult = asRecord(top.result);
  const raw = hasKnownField(nestedAnalysis) ? nestedAnalysis : hasKnownField(nestedResult) ? nestedResult : top;
  const enabled = (module: AnalysisModule) => modules.includes(module);
  const records = (module: AnalysisModule, value: unknown) => enabled(module) && Array.isArray(value)
    ? value.slice(0, 12).map(asRecord)
    : [];
  return {
    naturalTranslation: text(raw.naturalTranslation) || '暂无翻译',
    summary: text(raw.summary) || '暂无总结',
    phrases: records('phrases', raw.phrases).flatMap((item) => {
      const sourceQuote = text(item.sourceQuote);
      const english = text(item.english);
      return sourceQuote && english ? [{
        sourceQuote,
        english,
        meaningZh: text(item.meaningZh) || '暂无释义',
        usageNote: text(item.usageNote) || '结合当前语境理解。'
      }] : [];
    }),
    keywords: records('keywords', raw.keywords).flatMap((item) => {
      const sourceTerm = text(item.sourceTerm);
      const english = text(item.english);
      return sourceTerm && english ? [{ sourceTerm, english, explanation: text(item.explanation) || '结合当前语境理解。' }] : [];
    }),
    structure: records('structure', raw.structure).flatMap((item) => {
      const sourceQuote = text(item.sourceQuote);
      return sourceQuote ? [{ sourceQuote, role: text(item.role) || '内容要点', logic: text(item.logic) || '承接当前语境。' }] : [];
    }),
    grammar: records('grammar', raw.grammar).flatMap((item) => {
      const sourceQuote = text(item.sourceQuote);
      const pattern = text(item.pattern);
      return sourceQuote && pattern ? [{ sourceQuote, pattern, explanation: text(item.explanation) || '结合当前语境理解。' }] : [];
    }),
    collocations: records('collocations', raw.collocations).flatMap((item) => {
      const sourceQuote = text(item.sourceQuote);
      const english = text(item.english);
      return sourceQuote && english ? [{ sourceQuote, english, explanation: text(item.explanation) || '常用语境搭配。' }] : [];
    }),
    examples: records('examples', raw.examples).flatMap((item) => {
      const phrase = text(item.phrase);
      const sentence = text(item.sentence);
      return phrase && sentence ? [{ phrase, sentence, translationZh: text(item.translationZh) || '暂无译文' }] : [];
    }),
    pitfalls: records('pitfalls', raw.pitfalls).flatMap((item) => {
      const sourceQuote = text(item.sourceQuote);
      const warning = text(item.warning);
      return sourceQuote && warning ? [{ sourceQuote, warning, betterExpression: text(item.betterExpression) || '请结合完整语境表达。' }] : [];
    })
  };
}

function hasKnownField(value: Record<string, unknown>): boolean {
  return ['naturalTranslation', 'summary', 'phrases', 'keywords', 'structure', 'grammar', 'collocations', 'examples', 'pitfalls']
    .some((field) => field in value);
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
}

function text(value: unknown): string {
  return typeof value === 'string' ? value.trim() : '';
}

export function filterAnalysisQuotes(result: AnalysisResult, selectedText: string, modules: AnalysisModule[]): AnalysisResult {
  // Models often add a space or sentence punctuation around a quote. Keep the
  // scope guard strict, but tolerate those harmless formatting differences.
  const inSelection = (quote: string) => {
    if (typeof quote !== 'string' || !quote.trim()) return false;
    if (selectedText.includes(quote)) return true;
    const normalizedSelection = normalizeQuote(selectedText);
    const normalizedQuote = normalizeQuote(quote);
    return Boolean(normalizedQuote) && normalizedSelection.includes(normalizedQuote);
  };
  return {
    ...result,
    phrases: modules.includes('phrases') ? result.phrases.filter((item) => inSelection(item.sourceQuote)) : [],
    keywords: modules.includes('keywords') ? result.keywords.filter((item) => inSelection(item.sourceTerm)) : [],
    structure: modules.includes('structure') ? result.structure.filter((item) => inSelection(item.sourceQuote)) : [],
    grammar: modules.includes('grammar') ? result.grammar.filter((item) => inSelection(item.sourceQuote)) : [],
    collocations: modules.includes('collocations') ? result.collocations.filter((item) => inSelection(item.sourceQuote)) : [],
    examples: modules.includes('examples') ? result.examples.filter((item) => inSelection(item.phrase)) : [],
    pitfalls: modules.includes('pitfalls') ? result.pitfalls.filter((item) => inSelection(item.sourceQuote)) : []
  };
}

function normalizeQuote(value: string): string {
  return value
    .replace(/[\u200b\u00a0]/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[\s\p{P}\p{S}]+|[\s\p{P}\p{S}]+$/gu, '')
    .trim();
}
