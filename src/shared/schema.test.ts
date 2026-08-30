import { analysisSchema, translationSchema } from './schema';

describe('analysis schema', () => {
  it('accepts a complete structured analysis', () => {
    const value = {
      naturalTranslation: 'Zero build steps and no dependencies.',
      summary: '介绍技术实现约束。',
      phrases: [{ sourceQuote: '零构建', english: 'zero build steps', meaningZh: '无需构建流程', usageNote: '强调工程简洁性' }],
      keywords: [{ sourceTerm: '依赖', english: 'dependency', explanation: '软件所需的外部包' }],
      structure: [{ sourceQuote: '零构建、零依赖', role: '并列说明', logic: '补充技术特征' }],
      grammar: [],
      collocations: [],
      examples: [],
      pitfalls: []
    };
    expect(analysisSchema.parse(value)).toEqual(value);
  });

  it('rejects incomplete output', () => {
    expect(() => analysisSchema.parse({ naturalTranslation: 'Only one field' })).toThrow();
  });

  it('accepts language learning modules', () => {
    const value = {
      naturalTranslation: 'Use context to understand the phrase.',
      summary: '学习语境表达。',
      phrases: [],
      keywords: [],
      structure: [],
      grammar: [{ sourceQuote: '结合上下文', pattern: '动宾结构', explanation: '说明动作和对象的关系' }],
      collocations: [{ sourceQuote: '地道表达', english: 'idiomatic expression', explanation: '常见搭配' }],
      examples: [{ phrase: 'in context', sentence: 'Read the sentence in context.', translationZh: '结合语境阅读句子。' }],
      pitfalls: [{ sourceQuote: '分析单词', warning: '不要逐词直译', betterExpression: 'translate the idea as a whole' }]
    };
    expect(analysisSchema.parse(value)).toEqual(value);
  });
});

describe('translation schema', () => {
  it('requires both the complete sentence and selected span translations', () => {
    expect(translationSchema.parse({
      fullSentenceTranslation: 'File navigation clearly warns about paths outside the project.',
      selectedTranslation: 'clearly warns about paths outside the project'
    })).toEqual({
      fullSentenceTranslation: 'File navigation clearly warns about paths outside the project.',
      selectedTranslation: 'clearly warns about paths outside the project'
    });
    expect(() => translationSchema.parse({ fullSentenceTranslation: 'Incomplete' })).toThrow();
  });
});
