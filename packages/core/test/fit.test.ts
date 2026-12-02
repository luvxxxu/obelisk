import { describe, expect, test } from 'bun:test';
import { addDays } from '../src/dates';
import { fitDialChanges, fitDialDropped, fitOddsAt, fitToDate, reverseFitChanges, type FitInput } from '../src/fit';
import { NO_HISTORY, type OddsInput, type OddsTask } from '../src/odds';
import { DEFAULT_WORK_HOURS } from '../src/timeplan';
import type { Priority } from '../src/types';

const TODAY = '2026-11-16'; // Monday
const FRIDAY = '2026-11-20';
const H = DEFAULT_WORK_HOURS; // 8h days, Mon–Fri

// Ids are uuids so changes pass the apply schema in the apps.
let n = 0;
const uid = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
const T = (p: Partial<OddsTask> = {}): OddsTask => {
  const id = p.id ?? uid();
  return {
    id,
    title: id,
    number: n,
    projectId: 'p',
    status: 'todo',
    priority: 0,
    fixed: false,
    startDate: null,
    startTime: null,
    dueDate: null,
    dueTime: null,
    estimateMinutes: 120,
    actualMinutes: 0,
    queues: ['me'],
    ...p,
  };
};

const person = { hours: H, calibration: { ...NO_HISTORY, focus: 0.75 } };
const odds = (tasks: OddsTask[], extra: Partial<OddsInput> = {}): OddsInput => ({
  today: TODAY,
  nowMinutes: 9 * 60,
  tasks,
  deps: [],
  people: new Map([['me', person]]),
  ...extra,
});
const fit = (o: OddsInput, extra: Partial<FitInput> = {}) =>
  fitToDate({ odds: o, projectId: 'p', target: FRIDAY, confidence: 0.85, runs: 200, searchRuns: 100, ...extra });

/** Twelve two-hour tasks due Friday: about a week of work for one person, four of each priority. */
function crowded() {
  const tasks = ([3, 3, 3, 3, 1, 1, 1, 1, 0, 0, 0, 0] as Priority[]).map((priority) => T({ priority, dueDate: FRIDAY }));
  return { tasks, o: odds(tasks) };
}

describe('scope', () => {
  test('the project’s work dated by the target or undated; later work is out', () => {
    const a = T({ dueDate: '2026-11-18' });
    const b = T({ dueDate: null });
    const c = T({ dueDate: '2026-11-27' });
    const d = T({ startDate: '2026-11-25' });
    const other = T({ projectId: 'q', dueDate: '2026-11-18' });
    const r = fit(odds([a, b, c, d, other]));
    expect(r.tasks.map((t) => t.taskId).sort()).toEqual([a.id, b.id].sort());
    expect(r.laterIds.sort()).toEqual([c.id, d.id].sort());
    expect(r.scope).toMatchObject({ open: 2, later: 2, estimated: 2 });
  });

  test('light work already fits: nothing to give up', () => {
    const r = fit(odds([T({ dueDate: FRIDAY }), T({ dueDate: FRIDAY })]));
    expect(r.fits).toBe(true);
    expect(r.probability).toBeGreaterThanOrEqual(0.85);
    expect(r.enough).toBe(0);
    expect(r.options).toEqual([]);
    expect(r.earliest! <= FRIDAY).toBe(true);
  });
});

describe('the dial', () => {
  test('drops the cheapest tier first, never high priority, and reaches the confidence', () => {
    const { tasks, o } = crowded();
    const r = fit(o);
    expect(r.fits).toBe(false);
    expect(r.ladder.length).toBeGreaterThan(1);
    const prio = new Map(tasks.map((t) => [t.id, t.priority]));
    const tiers = r.ladder.slice(1).map((s) => Math.max(...s.taskIds.map((id) => prio.get(id)!)));
    expect(tiers).toEqual([...tiers].sort((a, b) => a - b));
    expect(tiers.every((t) => t < 3)).toBe(true);
    expect(r.enough).not.toBeNull();
    expect(r.ladder[r.enough!]!.probability).toBeGreaterThanOrEqual(0.85);
    // Each click helps (common random numbers: no noise between steps).
    for (let k = 1; k < r.ladder.length; k++) expect(r.ladder[k]!.probability).toBeGreaterThanOrEqual(r.ladder[k - 1]!.probability - 0.02);
    for (const t of r.tasks) if (prio.get(t.taskId) === 3) expect(t.role).toBe('high');
  });

  test('a drop moves the due date to the first workday after the target', () => {
    const { o } = crowded();
    const r = fit(o);
    const changes = fitDialChanges(r, r.enough!);
    expect(changes.length).toBeGreaterThan(0);
    for (const c of changes) expect(c).toMatchObject({ kind: 'drop', from: FRIDAY, to: '2026-11-23' });
    expect(fitDialDropped(r, r.enough!).size).toBe(changes.length);
    expect(fitDialChanges(r, 0)).toEqual([]);
  });

  test('the drop option is the shortest helpful set and reaches', () => {
    const { o } = crowded();
    const r = fit(o);
    const drop = r.options.find((x) => x.kind === 'drop')!;
    expect(drop.reaches).toBe(true);
    expect(drop.probability).toBeGreaterThanOrEqual(0.85);
    expect(drop.changes.length).toBeLessThanOrEqual(fitDialChanges(r, r.enough!).length);
    expect(r.options[0]!.reaches).toBe(true);
  });

  test('work leaves with the scope work that waits on it; work a must-have waits on stays', () => {
    const a = T({ priority: 0, dueDate: '2026-11-18', estimateMinutes: 600 });
    const b = T({ priority: 1, dueDate: FRIDAY, estimateMinutes: 600 });
    const c = T({ priority: 0, dueDate: '2026-11-18', estimateMinutes: 600 });
    const must = T({ priority: 3, dueDate: FRIDAY, estimateMinutes: 600 });
    const deps = [
      { taskId: b.id, dependsOnId: a.id },
      { taskId: must.id, dependsOnId: c.id },
    ];
    const r = fit(odds([a, b, c, must], { deps }));
    const role = new Map(r.tasks.map((t) => [t.taskId, t.role]));
    expect(role.get(c.id)).toBe('needed');
    expect(role.get(a.id)).toBe('droppable');
    for (const s of r.ladder.slice(1)) {
      if (s.taskIds.includes(a.id)) expect(s.taskIds).toContain(b.id);
      expect(s.taskIds).not.toContain(c.id);
    }
  });

  test('fixed and booked work never drops', () => {
    const fixed = T({ priority: 0, fixed: true, dueDate: FRIDAY, estimateMinutes: 900 });
    const meeting = T({ priority: 0, startDate: '2026-11-18', startTime: '10:00', dueDate: '2026-11-18', dueTime: '11:00' });
    const rest = Array.from({ length: 6 }, () => T({ priority: 0, dueDate: FRIDAY, estimateMinutes: 180 }));
    const r = fit(odds([fixed, meeting, ...rest]));
    const role = new Map(r.tasks.map((t) => [t.taskId, t.role]));
    expect(role.get(fixed.id)).toBe('fixed');
    expect(role.get(meeting.id)).toBe('event');
    for (const s of r.ladder) expect(s.taskIds).not.toContain(fixed.id);
  });

  test('locked work (no edit access) never drops', () => {
    const { tasks, o } = crowded();
    const locked = new Set(tasks.filter((t) => t.priority === 0).map((t) => t.id));
    const r = fit(o, { locked });
    for (const s of r.ladder) for (const id of s.taskIds) expect(locked.has(id)).toBe(false);
    expect(r.tasks.filter((t) => locked.has(t.taskId)).every((t) => t.role === 'locked')).toBe(true);
  });

  test('same day, same answer', () => {
    const { o } = crowded();
    const a = fit(o);
    const b = fit(o);
    expect(b).toEqual(a);
  });
});

describe('other options', () => {
  test('defer: other work the same person would do first moves past the target', () => {
    const mine = Array.from({ length: 6 }, () => T({ priority: 3, dueDate: FRIDAY, estimateMinutes: 180 }));
    const other = [T({ projectId: 'q', dueDate: '2026-11-17', estimateMinutes: 480 }), T({ projectId: 'q', dueDate: '2026-11-18', estimateMinutes: 480 })];
    const r = fit(odds([...mine, ...other]));
    const defer = r.options.find((x) => x.kind === 'defer')!;
    expect(defer).toBeDefined();
    expect(defer.probability).toBeGreaterThan(r.probability + 0.05);
    for (const c of defer.changes) {
      expect(c.kind).toBe('defer');
      expect(other.map((t) => t.id)).toContain(c.taskId);
      expect((c as { to: string }).to).toBe('2026-11-23');
    }
    // Nothing optional in the project: no drop option.
    expect(r.options.find((x) => x.kind === 'drop')).toBeUndefined();
  });

  test('assign: late work goes to a teammate with room', () => {
    const tasks = Array.from({ length: 8 }, (_, i) => T({ priority: 3, dueDate: FRIDAY, estimateMinutes: 240, queues: ['me'], status: i === 0 ? 'doing' : 'todo' }));
    const o = odds(tasks, { people: new Map([['me', person], ['you', person]]) });
    const r = fit(o, { assignable: ['me', 'you'] });
    const assign = r.options.find((x) => x.kind === 'assign')!;
    expect(assign).toBeDefined();
    expect(assign.probability).toBeGreaterThan(r.probability + 0.05);
    for (const c of assign.changes) expect(c).toMatchObject({ kind: 'assign', from: ['me'], to: ['you'] });
    // The task already under way stays with whoever started it.
    expect(assign.changes.map((c) => c.taskId)).not.toContain(tasks[0]!.id);
  });

  test('date: the earliest date the work as it is reaches the confidence', () => {
    const { o } = crowded();
    const r = fit(o);
    const date = r.options.find((x) => x.kind === 'date')!;
    expect(date.date! > FRIDAY).toBe(true);
    expect(date.date).toBe(r.earliest);
    expect(date.probability).toBeGreaterThanOrEqual(0.85);
    expect(fitOddsAt(r.ladder[0]!.curve, 4)).toBeLessThan(0.85);
  });

  test('harm: work elsewhere that waits on a dropped task is reported', () => {
    // No estimate: the task is held to its due date record, so moving the date moves the finish.
    const a = T({ priority: 0, dueDate: '2026-11-17', estimateMinutes: null });
    const rest = Array.from({ length: 5 }, () => T({ priority: 3, dueDate: FRIDAY, estimateMinutes: 240 }));
    const downstream = T({ projectId: 'q', dueDate: '2026-11-24', estimateMinutes: 60, queues: ['you'] });
    const o = odds([a, ...rest, downstream], { deps: [{ taskId: downstream.id, dependsOnId: a.id }], people: new Map([['me', person], ['you', person]]) });
    const r = fit(o);
    const drop = r.options.find((x) => x.kind === 'drop')!;
    expect(drop.changes.map((c) => c.taskId)).toEqual([a.id]);
    expect(drop.harmed.map((h) => h.taskId)).toContain(downstream.id);
  });
});

describe('helpers', () => {
  test('undo swaps every change', () => {
    const changes = [
      { kind: 'drop' as const, taskId: 'a', from: null, to: '2026-11-23' },
      { kind: 'assign' as const, taskId: 'b', from: ['x'], to: ['y'] },
    ];
    expect(reverseFitChanges(changes)).toEqual([
      { kind: 'drop', taskId: 'a', from: '2026-11-23', to: null },
      { kind: 'assign', taskId: 'b', from: ['y'], to: ['x'] },
    ]);
  });

  test('a busy space answers fast enough for a dial', () => {
    const projects = ['p', 'q', 'r', 's', 't'];
    const tasks: OddsTask[] = [];
    for (let i = 0; i < 160; i++) {
      tasks.push(T({ projectId: projects[i % 5]!, priority: (i % 4) as Priority, dueDate: addDays(TODAY, 2 + (i % 20)), estimateMinutes: 60 + (i % 5) * 30, queues: [i % 3 ? 'me' : 'you'] }));
    }
    const deps = tasks.slice(1).filter((_, i) => i % 4 === 0).map((t, i) => ({ taskId: t.id, dependsOnId: tasks[i * 4]!.id }));
    const o = odds(tasks, { deps, people: new Map([['me', person], ['you', person]]) });
    const t0 = performance.now();
    const r = fitToDate({ odds: o, projectId: 'p', target: addDays(TODAY, 10), confidence: 0.85, assignable: ['me', 'you'] });
    const ms = performance.now() - t0;
    console.log(`fit: 160 tasks, ${r.scope.open} in scope, P ${r.probability} → ${r.ladder.at(-1)!.probability}, ${r.ladder.length - 1} dial steps, ${r.options.map((x) => x.kind).join('/')} in ${Math.round(ms)}ms`);
    expect(r.ladder.length).toBeGreaterThan(1);
    expect(ms).toBeLessThan(4000);
  });
});
