import { scheduleReview } from './schedule';
import type { Rating, Review } from './schedule';
import { defaultFlashcards, minute, templateDate, type FlashcardSettings } from './settings';

interface StoredReview extends Review { project: string; id: string }
interface Activity { fresh: number; repeat: number; spentMs: number }
export interface RatingUndo {
  id: string;
  day: string;
  prior?: Review;
  revision: string;
  elapsedMs: number;
}
interface ReviewChange {
  status: 'saved' | 'stale' | 'limited';
  review?: Review;
  activity: Activity;
  undo?: RatingUndo;
}

function activityCounts(stored?: Partial<Activity>): Activity {
  const { fresh = 0, repeat = 0, spentMs = 0 } = stored ?? {};
  return { fresh, repeat, spentMs };
}

function unpackReview({ dueAt, interval, reviews, revision }: StoredReview): Review {
  return { dueAt, interval, reviews, revision };
}

export function timeBudgetReached(settings: FlashcardSettings, spentMs: number) {
  return settings.dailyMinutes > 0 && spentMs >= settings.dailyMinutes * minute;
}

let opening: Promise<IDBDatabase> | undefined;

function database() {
  return opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    const request = indexedDB.open('lode-flashcard-review', 2);
    request.onupgradeneeded = ({ oldVersion }) => {
      if (!oldVersion) request.result.createObjectStore('reviews', { keyPath: ['project', 'id'] }).createIndex('project', 'project');
      request.result.createObjectStore('activity', { keyPath: ['project', 'day'] });
    };
    request.onerror = () => reject(request.error);
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => { db.close(); opening = undefined; };
      resolve(db);
    };
  }).catch((error) => { opening = undefined; throw error; });
}

export async function loadReviews(vault: string) {
  const db = await database();
  return new Promise<Map<string, Review>>((resolve, reject) => {
    const request = db.transaction('reviews').objectStore('reviews').index('project').getAll(JSON.stringify(vault));
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(new Map((request.result as StoredReview[]).map((row) => [row.id, unpackReview(row)])));
  });
}

export async function reviewActivity(vault: string, day: string): Promise<Activity> {
  const db = await database();
  return new Promise((resolve, reject) => {
    const request = db.transaction('activity').objectStore('activity').get([JSON.stringify(vault), day]);
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(activityCounts(request.result));
  });
}

async function changeReview(
  vault: string, id: string, day: string,
  change: (prior: Review | undefined, activity: Activity) => ReviewChange,
) {
  const project = JSON.stringify(vault);
  const db = await database();
  return new Promise<ReviewChange>((resolve, reject) => {
    const transaction = db.transaction(['reviews', 'activity'], 'readwrite', { durability: 'strict' });
    const store = transaction.objectStore('reviews');
    const counts = transaction.objectStore('activity');
    const request = store.get([project, id]);
    const count = counts.get([project, day]);
    let result: ReviewChange;
    transaction.onabort = () => reject(transaction.error);
    transaction.oncomplete = () => resolve(result);
    count.onsuccess = () => {
      const prior = request.result ? unpackReview(request.result) : undefined;
      result = change(prior, activityCounts(count.result));
      if (result.status !== 'saved') return;
      if (result.review) store.put({ project, id, ...result.review });
      else store.delete([project, id]);
      counts.put({ project, day, ...result.activity });
    };
  });
}

export async function recordReview(
  vault: string, id: string, expected: Review | undefined, rating: Rating, now: number,
  elapsedMs: number, settings = defaultFlashcards,
) {
  const day = templateDate(new Date(now));
  const revision = crypto.randomUUID();
  const result = await changeReview(vault, id, day, (prior, activity) => {
    if (prior?.reviews !== expected?.reviews || prior?.revision !== expected?.revision || (prior?.dueAt ?? now) > now) {
      return { status: 'stale', review: prior, activity };
    }
    const category = prior ? 'repeat' : 'fresh';
    const limit = prior ? settings.reviewLimit : settings.newLimit;
    if (timeBudgetReached(settings, activity.spentMs) || (limit > 0 && activity[category] >= limit)) {
      return { status: 'limited', review: prior, activity };
    }
    return {
      status: 'saved',
      review: { ...scheduleReview(rating, prior, now, settings.preset), revision },
      activity: { ...activity, [category]: activity[category] + 1, spentMs: activity.spentMs + elapsedMs },
      undo: { id, day, prior, revision, elapsedMs },
    };
  });
  return { ...result, day };
}

export function undoReview(vault: string, undo: RatingUndo) {
  const { id, day, prior, revision, elapsedMs } = undo;
  return changeReview(vault, id, day, (current, activity) => {
    if (current?.revision !== revision) return { status: 'stale', review: current, activity };
    const category = prior ? 'repeat' : 'fresh';
    return {
      status: 'saved',
      review: prior,
      activity: { ...activity, [category]: activity[category] - 1, spentMs: activity.spentMs - elapsedMs },
    };
  });
}
