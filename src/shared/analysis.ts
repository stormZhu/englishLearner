import type { AnalysisModule, AnalysisResult } from './types';

export function filterAnalysisQuotes(result: AnalysisResult, selectedText: string, modules: AnalysisModule[]): AnalysisResult {
  const inSelection = (quote: string) => typeof quote === 'string' && quote.trim().length > 0 && selectedText.includes(quote);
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
