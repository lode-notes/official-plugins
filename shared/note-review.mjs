export function reviewDay(date = new Date()) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()]
    .map((part, index) => String(part).padStart(index === 0 ? 4 : 2, '0')).join('-');
}

export function reviewSchedule(interval, lastReviewed, today = reviewDay()) {
  if (typeof interval !== 'number' || !Number.isInteger(interval) || interval < 1 || interval > 36500) return;

  if (typeof lastReviewed === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(lastReviewed)) {
    const date = new Date(lastReviewed);
    if (Number.isFinite(+date) && date.toISOString().slice(0, 10) === lastReviewed) {
      date.setUTCDate(date.getUTCDate() + interval);
      const due = date.toISOString().split('T')[0];
      if (due.length === 10) return { due, status: due < today ? 'Overdue' : 'Current' };
    }
  }
  return { due: null, status: 'Needs review' };
}
