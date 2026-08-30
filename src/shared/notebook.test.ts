import { describe, expect, it } from 'vitest';
import { applyReview, isNotebookDue } from './notebook';
import type { NotebookEntry } from './types';

const entry: NotebookEntry = {
  id: 'one', kind: 'phrase', sourceQuote: '测试', english: 'test', meaningZh: '测试', usageNote: '', sourceSentence: '测试', naturalTranslation: 'test', pageTitle: '', pageUrl: '', tags: [], createdAt: 0, status: 'new', reviewCount: 0, nextReviewAt: 0
};

describe('notebook review scheduling', () => {
  it('marks forgotten items as learning and due tomorrow', () => {
    const reviewed = applyReview(entry, 'forgot', 1000);
    expect(reviewed.status).toBe('learning');
    expect(reviewed.nextReviewAt).toBe(1000 + 24 * 60 * 60 * 1000);
  });

  it('promotes remembered items after repeated reviews', () => {
    const reviewed = applyReview({ ...entry, reviewCount: 2 }, 'remembered', 1000);
    expect(reviewed.status).toBe('mastered');
    expect(isNotebookDue(reviewed, 1000)).toBe(false);
  });
});
