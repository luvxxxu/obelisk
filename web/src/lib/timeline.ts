import { addDays, type ISODate, type Task } from '@obelisk/core';
import type { TimedSpan } from './reschedule';

/**
 * Whole-day reschedule maths the app still needs outside the timeline (the task menu's "하루 미루기"
 * and friends). The timeline's own geometry and drag maths live in noon-ui
 * (packages/ui/src/domain/Timeline/geometry.ts).
 */

export type DragMode = 'move' | 'start' | 'end';

/** First and last day a task occupies (a lone date counts for both), or null if it has none. */
export function daySpan(t: Pick<Task, 'startDate' | 'dueDate'>): { s: ISODate; e: ISODate } | null {
  const a = t.startDate ?? t.dueDate;
  const b = t.dueDate ?? t.startDate;
  return a && b ? { s: a, e: b } : null;
}

/** Whole-day move or resize (day scale, and untimed edges in hour scale). Times stay as they are. */
export function nextByDays(t: Task, mode: DragMode, delta: number): TimedSpan {
  const sp = daySpan(t)!;
  if (mode === 'move') {
    return {
      startDate: t.startDate ? addDays(t.startDate, delta) : null,
      dueDate: t.dueDate ? addDays(t.dueDate, delta) : null,
    };
  }
  if (mode === 'end') {
    const e = addDays(sp.e, delta);
    const end = e < sp.s ? sp.s : e;
    return { startDate: t.startDate ?? (t.dueDate ? sp.s : null), dueDate: end };
  }
  const st = addDays(sp.s, delta);
  const start = st > sp.e ? sp.e : st;
  return { startDate: start, dueDate: t.dueDate ?? sp.e };
}
