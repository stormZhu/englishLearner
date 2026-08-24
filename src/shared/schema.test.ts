import { analysisSchema } from './schema';

describe('analysis schema', () => {
  it('accepts a complete structured analysis', () => {
    const value = {
      naturalTranslation: 'Zero build steps and no dependencies.',
      summary: '介绍技术实现约束。',
      phrases: [{ sourceQuote: '零构建', english: 'zero build steps', meaningZh: '无需构建流程', usageNote: '强调工程简洁性' }],
      keywords: [{ sourceTerm: '依赖', english: 'dependency', explanation: '软件所需的外部包' }],
      structure: [{ sourceQuote: '零构建、零依赖', role: '并列说明', logic: '补充技术特征' }]
    };
    expect(analysisSchema.parse(value)).toEqual(value);
  });

  it('rejects incomplete output', () => {
    expect(() => analysisSchema.parse({ naturalTranslation: 'Only one field' })).toThrow();
  });
});
