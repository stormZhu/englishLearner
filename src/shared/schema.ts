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

const grammarSchema = z.object({
  sourceQuote: z.string().min(1),
  pattern: z.string().min(1),
  explanation: z.string().min(1)
});

const collocationSchema = z.object({
  sourceQuote: z.string().min(1),
  english: z.string().min(1),
  explanation: z.string().min(1)
});

const exampleSchema = z.object({
  phrase: z.string().min(1),
  sentence: z.string().min(1),
  translationZh: z.string().min(1)
});

const pitfallSchema = z.object({
  sourceQuote: z.string().min(1),
  warning: z.string().min(1),
  betterExpression: z.string().min(1)
});

export const analysisSchema = z.object({
  naturalTranslation: z.string().min(1),
  summary: z.string().min(1),
  phrases: z.array(phraseSchema).max(12),
  keywords: z.array(keywordSchema).max(12),
  structure: z.array(structureSchema).max(12),
  grammar: z.array(grammarSchema).max(12),
  collocations: z.array(collocationSchema).max(12),
  examples: z.array(exampleSchema).max(12),
  pitfalls: z.array(pitfallSchema).max(12)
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
    },
    grammar: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          sourceQuote: { type: 'string' },
          pattern: { type: 'string' },
          explanation: { type: 'string' }
        },
        required: ['sourceQuote', 'pattern', 'explanation']
      }
    },
    collocations: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          sourceQuote: { type: 'string' },
          english: { type: 'string' },
          explanation: { type: 'string' }
        },
        required: ['sourceQuote', 'english', 'explanation']
      }
    },
    examples: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          phrase: { type: 'string' },
          sentence: { type: 'string' },
          translationZh: { type: 'string' }
        },
        required: ['phrase', 'sentence', 'translationZh']
      }
    },
    pitfalls: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        properties: {
          sourceQuote: { type: 'string' },
          warning: { type: 'string' },
          betterExpression: { type: 'string' }
        },
        required: ['sourceQuote', 'warning', 'betterExpression']
      }
    }
  },
  required: ['naturalTranslation', 'summary', 'phrases', 'keywords', 'structure', 'grammar', 'collocations', 'examples', 'pitfalls']
} as const;

export const translationJsonSchema = {
  type: 'object',
  additionalProperties: false,
  properties: {
    fullSentenceTranslation: { type: 'string' },
    selectedTranslation: { type: 'string' }
  },
  required: ['fullSentenceTranslation', 'selectedTranslation']
} as const;

export const translationSchema = z.object({
  fullSentenceTranslation: z.string().min(1),
  selectedTranslation: z.string().min(1)
});
