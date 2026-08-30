import type { NotebookEntry, ReviewOutcome } from './types';

const DAY = 24 * 60 * 60 * 1000;

export function isNotebookDue(entry: NotebookEntry, now = Date.now()): boolean {
  return entry.status !== 'ignored' && entry.nextReviewAt <= now;
}

export function applyReview(entry: NotebookEntry, outcome: ReviewOutcome, now = Date.now()): NotebookEntry {
  const reviewCount = entry.reviewCount + 1;
  if (outcome === 'forgot') {
    return { ...entry, status: 'learning', rating: 1, reviewCount, lastReviewedAt: now, nextReviewAt: now + DAY };
  }
  if (outcome === 'hard') {
    const interval = Math.min(7, Math.max(1, reviewCount));
    return { ...entry, status: 'learning', rating: 3, reviewCount, lastReviewedAt: now, nextReviewAt: now + interval * DAY };
  }
  const interval = Math.min(90, Math.max(3, 3 * (2 ** Math.min(reviewCount - 1, 5))));
  return { ...entry, status: reviewCount >= 3 ? 'mastered' : 'learning', rating: 5, reviewCount, lastReviewedAt: now, nextReviewAt: now + interval * DAY };
}

export function statusLabel(status: NotebookEntry['status']): string {
  return { new: '新收藏', learning: '学习中', mastered: '已掌握', ignored: '已忽略' }[status];
}
