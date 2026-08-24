import { z } from 'zod';

const phraseSchema = z.object({
  sourceQuote: z.string().min(1),
  english: z.string().min(1),
  meaningZh: z.string().min(1),
  usageNote: z.string().min(1)
});

const keywordSchema = z.object({
  sourceTerm: z.string().min(1),
  english: z.string().min(1),
  explanation: z.string().min(1)
});

const structureSchema = z.object({
  sourceQuote: z.string().min(1),
  role: z.string().min(1),
  logic: z.string().min(1)
});

export const analysisSchema = z.object({
  naturalTranslation: z.string().min(1),
  summary: z.string().min(1),
  phrases: z.array(phraseSchema).max(12),
  keywords: z.array(keywordSchema).max(12),
  structure: z.array(structureSchema).max(12)
});

export const analysisJsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    naturalTranslation: { type: 'string' },
    summary: { type: 'string' },
    phrases: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          sourceQuote: { type: 'string' },
          english: { type: 'string' },
          meaningZh: { type: 'string' },
          usageNote: { type: 'string' }
        },
        required: ['sourceQuote', 'english', 'meaningZh', 'usageNote']
      }
    },
    keywords: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          sourceTerm: { type: 'string' },
          english: { type: 'string' },
          explanation: { type: 'string' }
        },
        required: ['sourceTerm', 'english', 'explanation']
      }
    },
    structure: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          sourceQuote: { type: 'string' },
          role: { type: 'string' },
          logic: { type: 'string' }
        },
        required: ['sourceQuote', 'role', 'logic']
      }
    }
  },
  required: ['naturalTranslation', 'summary', 'phrases', 'keywords', 'structure']
} as const;
