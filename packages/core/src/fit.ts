/**
 * Backward planning (역산 플래닝, the Scope Dial): "what has to give for this project to be done by
 * that date, this sure?"
 *
 * Finish-date odds (odds.ts) answer "when will it be done?". This turns the question around. Given a
 * project, a target date and a confidence, it simulates the space as it is, then searches for the
 * smallest change that gets the project's work done by the date often enough:
 *
 *  - Drop (빼기): move optional work past the target, together with the scope work that waits on it.
 *    Priority says what is optional: none, then low, then medium; high, fixed and booked work stay.
 *    The ladder drops one piece at a time, the most helpful first within the cheapest tier. It is
 *    what the dial turns through, and its shortest prefix that reaches the confidence (pruned) is
 *    the drop option.
 *  - Defer (미루기): move other work that the same people would do first (another project, due
 *    earlier) past the target.
 *  - Hand over (담당자 바꾸기): give late work to a teammate with room (organizations).
 *  - Date (목표일 옮기기): the earliest date the work as it is reaches the confidence.
 *
 * Scope: the project's open work dated by the target, or undated (undated work is aimed at the
 * target). Work already dated after the target is out of scope. That is where a drop puts it, so a
 * dial applied once reads as settled the next time.
 *
 * Every variant uses the same seed and per-task random streams, so two variants differ only by what
 * changed. Pure TypeScript, no I/O.
 */
import { z } from 'zod';
import { addDays, diffDays, weekday, type ISODate } from './dates';
import {
  HARM_STEP,
  seedOf,
  simPrepare,
  simQuantiles,
  simRun,
  simTaskOdds,
  UNASSIGNED,
  type DateOdds,
  type OddsInput,
  type OddsTask,
  type SimPlan,
  type SimRuns,
} from './odds';
import { isoDate, uuid } from './schemas';
import { isAppointment, isMilestone } from './timeplan';
import type { Priority } from './types';

// ───────────────────────────── inputs

export const FIT_CONFIDENCES = [0.7, 0.8, 0.85, 0.9, 0.95] as const;
export const DEFAULT_FIT_CONFIDENCE = 0.85;

const confidence = z.number().min(0.5).max(0.99);

/** GET /api/projects/:id/fit?date=&confidence= */
export const fitQuery = z.object({
  date: isoDate,
  confidence: z.coerce.number().pipe(confidence).default(DEFAULT_FIT_CONFIDENCE),
});
export type FitQuery = z.infer<typeof fitQuery>;

export const fitChange = z.discriminatedUnion('kind', [
  /** Out of this date's scope: the due date moves past the target. `to` null only when undoing. */
  z.object({ kind: z.literal('drop'), taskId: uuid, from: isoDate.nullable(), to: isoDate.nullable() }),
  /** Other work out of the way: its due date moves past the target. */
  z.object({ kind: z.literal('defer'), taskId: uuid, from: isoDate.nullable(), to: isoDate.nullable() }),
  /** Someone else does it: the whole assignee list, before and after. */
  z.object({ kind: z.literal('assign'), taskId: uuid, from: z.array(uuid).max(20), to: z.array(uuid).max(20) }),
]);
export type FitChange = z.infer<typeof fitChange>;

/** POST /api/projects/:id/fit/apply: the changes exactly as offered; a `from` that moved on is refused. */
export const fitApplyInput = z.object({
  date: isoDate,
  confidence,
  changes: z.array(fitChange).min(1).max(200),
  /** Putting an earlier apply back (실행 취소). */
  undo: z.boolean().optional(),
});
export type FitApplyInput = z.infer<typeof fitApplyInput>;

// ───────────────────────────── what the apps get back

export type FitOptionKind = 'drop' | 'defer' | 'assign' | 'date';

/** Why a scope task stays put (or that it may go). */
export type FitTaskRole = 'droppable' | 'high' | 'fixed' | 'locked' | 'needed' | 'event';

export interface FitHarm {
  taskId: string;
  kind: 'late' | 'conflict';
  before: number;
  after: number;
}

export interface FitOption {
  /** Stable for the same changes: MCP applies an option by id. */
  id: string;
  kind: FitOptionKind;
  /** Empty for 'date'. */
  changes: FitChange[];
  /** 'date': the earliest date that reaches the confidence. */
  date: ISODate | null;
  /** Chance the scope is done by the target with this change (by `date` for 'date'). */
  probability: number;
  reaches: boolean;
  finish: DateOdds;
  /** Other work that gets noticeably less likely to be on time (or more likely to conflict). */
  harmed: FitHarm[];
  cost: number;
}

/** One click of the dial: what it adds to the drop, and the odds after it. */
export interface FitStep {
  /** Tasks this step drops (one task and the scope work waiting on it). Empty for step 0, as is. */
  taskIds: string[];
  /** This step's changes; position k applies steps 1..k (see `fitDialChanges`). */
  changes: FitChange[];
  probability: number;
  finish: DateOdds;
  /** Finish quantiles in days from today (0, 1/40, …, 1), to read the odds of another date. */
  curve: number[];
}

export interface FitTask {
  taskId: string;
  priority: Priority;
  role: FitTaskRole;
  /** Chance it is still open after the target, as things are. */
  late: number;
  p85: ISODate | null;
  remainingMinutes: number;
  /** The dial position that drops it (1-based), null when the dial never does. */
  dropAt: number | null;
}

export interface FitReport {
  today: ISODate;
  projectId: string;
  target: ISODate;
  confidence: number;
  runs: number;
  scope: {
    /** Open work in scope (dated by the target or undated). */
    open: number;
    done: number;
    /** Open project work dated after the target: out of scope. */
    later: number;
    estimated: number;
    remainingMinutes: number;
  };
  laterIds: string[];
  /** As things are. */
  probability: number;
  finish: DateOdds;
  /** Already at the confidence. */
  fits: boolean;
  /** Earliest date the scope as it is reaches the confidence (null: beyond the horizon). */
  earliest: ISODate | null;
  tasks: FitTask[];
  /** The dial: step 0 is as is, each next step drops one more piece. */
  ladder: FitStep[];
  /** First dial position that reaches the confidence (0 = already), null when none does. */
  enough: number | null;
  /** The alternatives, at most one per kind: those that reach the confidence first, then cheapest; the date last. */
  options: FitOption[];
}

/** GET /api/projects/:id/fit */
export interface FitResponse {
  report: FitReport;
}

// ───────────────────────────── the search

export interface FitInput {
  /** The whole space, as for finish-date odds (open work, links, people, the caller's other load). */
  odds: OddsInput;
  projectId: string;
  target: ISODate;
  confidence: number;
  /** Finished project tasks, for the progress line. */
  done?: number;
  /** Tasks the caller can't edit: never dropped, deferred or handed over. */
  locked?: ReadonlySet<string>;
  /** Organizations: who could take this project's work (user ids with edit access). */
  assignable?: readonly string[];
  runs?: number;
  /** Runs per candidate while searching. */
  searchRuns?: number;
  /** Dial positions after "as is". */
  maxSteps?: number;
}

/** Dropping costs more the more it matters. High priority never drops. */
const TIER_COST: Record<Priority, number> = { 0: 1, 1: 2, 2: 4, 3: Infinity };
const COST = { dropPerHour: 0.3, deferBase: 1, deferPerDay: 0.15, assign: 3, dateBase: 2, datePerDay: 1.5 };
/** A change has to move the odds at least this much to count (a dial step: STEP_GAIN). */
const GAIN_EPS = 0.003;
const STEP_GAIN = 0.01;
/** Candidates simulated per tier and dial step. */
const SHORTLIST = 8;
/** The dial stops once the date is this safe. */
const SAFE_ENOUGH = 0.99;
const CURVE_POINTS = 41;

interface Variant {
  /** Due-date overrides (drops, defers). */
  due: Map<string, ISODate | null>;
  queues: Map<string, readonly string[]>;
  dropped: Set<string>;
}

interface Eval {
  plan: SimPlan;
  sims: SimRuns;
  index: Map<string, number>;
  runs: number;
  probability: number;
  /** Scope finish per run (days from today). */
  finish: Int32Array;
  /** The confidence quantile of the finish: a second measure when the odds sit at 0 or 1. */
  q: number;
  /**
   * Expected number of scope tasks still open after the target. The finish is a maximum, so with
   * several late tasks dropping one barely moves it; this moves with every one of them.
   */
  lateSum: number;
}

const cloneVariant = (v: Variant): Variant => ({ due: new Map(v.due), queues: new Map(v.queues), dropped: new Set(v.dropped) });

/** FNV-1a, as hex. */
function hashHex(text: string): string {
  let h = 0x811c9dc5;
  for (let k = 0; k < text.length; k++) {
    h ^= text.charCodeAt(k);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16).padStart(8, '0');
}

const optionId = (kind: FitOptionKind, changes: readonly FitChange[], date: ISODate | null) => `${kind}-${hashHex(JSON.stringify([changes, date]))}`;

const isOpen = (t: OddsTask) => t.status === 'todo' || t.status === 'doing';
/** Work that takes time (a booked meeting or a milestone date doesn't). */
const isWork = (t: OddsTask) => !isAppointment(t) && !isMilestone(t);

export function fitToDate(input: FitInput): FitReport {
  const { odds, projectId, target } = input;
  const conf = input.confidence;
  const today = odds.today;
  const tOff = diffDays(target, today);
  const runs = input.runs ?? 240;
  const searchRuns = Math.min(runs, input.searchRuns ?? 100);
  const maxSteps = input.maxSteps ?? 10;
  const seed = odds.seed ?? seedOf(today);
  const horizon = Math.max(odds.horizonDays ?? 180, tOff + 90);
  const locked = input.locked ?? new Set<string>();

  const own = odds.tasks.filter((t) => !t.external && isOpen(t));
  const byId = new Map(own.map((t) => [t.id, t]));
  const dateKey = (t: OddsTask) => t.dueDate ?? t.startDate;
  const projectTasks = own.filter((t) => t.projectId === projectId);
  const scope = projectTasks.filter((t) => {
    const k = dateKey(t);
    return !k || k <= target;
  });
  const scopeSet = new Set(scope.map((t) => t.id));
  const laterIds = projectTasks.filter((t) => !scopeSet.has(t.id)).map((t) => t.id);
  const work = scope.filter(isWork);

  const succs = new Map<string, string[]>();
  for (const d of odds.deps) {
    if (!byId.has(d.taskId) || !byId.has(d.dependsOnId) || d.taskId === d.dependsOnId) continue;
    succs.set(d.dependsOnId, [...(succs.get(d.dependsOnId) ?? []), d.taskId]);
  }

  // ── what may go

  const baseRole = (t: OddsTask): FitTaskRole =>
    !isWork(t) ? 'event' : t.fixed ? 'fixed' : locked.has(t.id) ? 'locked' : t.priority === 3 ? 'high' : 'droppable';
  /** A task and the scope work that (transitively) waits on it: they leave together. */
  const closureOf = (id: string): string[] => {
    const out: string[] = [];
    const seen = new Set<string>();
    const queue = [id];
    while (queue.length) {
      const x = queue.shift()!;
      if (seen.has(x)) continue;
      seen.add(x);
      out.push(x);
      for (const s of succs.get(x) ?? []) if (scopeSet.has(s)) queue.push(s);
    }
    return out;
  };
  const roles = new Map<string, FitTaskRole>();
  const closures = new Map<string, string[]>();
  for (const t of scope) {
    let role = baseRole(t);
    if (role === 'droppable') {
      const c = closureOf(t.id);
      if (c.some((id) => baseRole(byId.get(id)!) !== 'droppable')) role = 'needed';
      else closures.set(t.id, c);
    }
    roles.set(t.id, role);
  }

  /** The first workday after the target for whoever does it. */
  const afterTarget = (t: OddsTask): ISODate => {
    const days = odds.people.get(t.queues[0] ?? UNASSIGNED)?.hours.days;
    let d = addDays(target, 1);
    for (let k = 0; k < 7 && days?.length && !days.includes(weekday(d)); k++) d = addDays(d, 1);
    return d;
  };

  // ── simulating a variant

  const simTasks = (v: Variant): OddsTask[] =>
    odds.tasks.map((t) => {
      let x = t;
      const q = v.queues.get(t.id);
      if (q) x = { ...x, queues: q };
      if (v.due.has(t.id)) {
        const d = v.due.get(t.id)!;
        x = { ...x, dueDate: d, dueTime: d ? x.dueTime : null };
      } else if (scopeSet.has(t.id) && !t.dueDate && isWork(t)) {
        // Undated scope work is aimed at the target (a plan's date, not a promise).
        x = { ...x, dueDate: target, noSlipHold: true };
      }
      return x;
    });

  const evaluate = (v: Variant, n: number): Eval => {
    const plan = simPrepare({ ...odds, tasks: simTasks(v), runs: n, seed, horizonDays: horizon });
    const sims = simRun(plan, n, seed);
    const index = new Map(plan.ids.map((id, i) => [id, i]));
    const members: number[] = [];
    for (const t of work) {
      if (v.dropped.has(t.id)) continue;
      const i = index.get(t.id);
      if (i !== undefined && plan.kind[i] === 'work') members.push(i);
    }
    const finish = new Int32Array(n);
    let ok = 0;
    let late = 0;
    for (let k = 0; k < n; k++) {
      let f = 0;
      for (const i of members) {
        const x = sims.finishes[k * plan.n + i]!;
        if (x > f) f = x;
        if (x > tOff) late++;
      }
      finish[k] = f;
      if (f <= tOff) ok++;
    }
    const sorted = Array.from(finish).sort((a, b) => a - b);
    const q = sorted[Math.min(n - 1, Math.max(0, Math.ceil(conf * n) - 1))] ?? 0;
    return { plan, sims, index, runs: n, probability: members.length ? ok / n : 1, finish, q, lateSum: late / n };
  };

  /**
   * Better odds first. Below the line, fewer late tasks (one ≈ 2 points) and an earlier confident
   * finish (one day ≈ 0.4 points) count too, so the dial keeps turning when the odds sit at 0.
   */
  const gainOf = (from: Eval, to: Eval) => to.probability - from.probability + 0.02 * (from.lateSum - to.lateSum) + 0.004 * (from.q - to.q);

  const lateShares = (e: Eval): Map<string, number> => {
    const out = new Map<string, number>();
    for (const t of work) {
      const i = e.index.get(t.id);
      if (i === undefined) continue;
      let late = 0;
      for (let k = 0; k < e.runs; k++) if (e.sims.finishes[k * e.plan.n + i]! > tOff) late++;
      out.set(t.id, late / e.runs);
    }
    return out;
  };
  const remainingOf = (e: Eval, id: string) => {
    const i = e.index.get(id);
    return i === undefined || e.plan.kind[i] !== 'work' ? 0 : e.plan.base[i]!;
  };

  const curveOf = (finish: Int32Array): number[] => {
    const s = Array.from(finish).sort((a, b) => a - b);
    return Array.from({ length: CURVE_POINTS }, (_, k) => s[Math.min(s.length - 1, Math.round((k / (CURVE_POINTS - 1)) * (s.length - 1)))] ?? 0);
  };

  const empty: Variant = { due: new Map(), queues: new Map(), dropped: new Set() };
  const base = evaluate(empty, runs);
  const baseSearch = evaluate(empty, searchRuns);
  const fits = base.probability >= conf;

  const drop = (v: Variant, ids: readonly string[]): Variant => {
    const w = cloneVariant(v);
    for (const id of ids) {
      w.dropped.add(id);
      w.due.set(id, afterTarget(byId.get(id)!));
    }
    return w;
  };
  const dropChange = (id: string): FitChange => {
    const t = byId.get(id)!;
    return { kind: 'drop', taskId: id, from: t.dueDate, to: afterTarget(t) };
  };
  const byNumber = (a: string, b: string) => (byId.get(a)!.number ?? 0) - (byId.get(b)!.number ?? 0);

  // ── the dial: one drop at a time, cheapest tier first, most helpful first within it

  interface Step {
    added: string[];
    tier: Priority;
    v: Variant;
    e: Eval;
  }
  const steps: Step[] = [{ added: [], tier: 0, v: empty, e: base }];
  {
    let cur = empty;
    let curSearch = baseSearch;
    let curFull = base;
    const used = new Set<string>();
    for (let step = 0; step < maxSteps && curFull.probability < SAFE_ENOUGH && work.length; step++) {
      const avail = [...closures]
        .filter(([id]) => !used.has(id))
        .map(([id, c]) => {
          const ids = c.filter((x) => !used.has(x)).sort(byNumber);
          return { id, ids, tier: Math.max(...ids.map((x) => byId.get(x)!.priority)) as Priority };
        });
      const late = lateShares(curSearch);
      const total = Math.max(1, work.reduce((n, t) => n + (cur.dropped.has(t.id) ? 0 : remainingOf(curSearch, t.id)), 0));
      let picked: { ids: string[]; tier: Priority; e: Eval } | null = null;
      for (const tier of [0, 1, 2] as const) {
        const shortlist = avail
          .filter((c) => c.tier === tier)
          .map((c) => ({ ...c, h: Math.max(...c.ids.map((x) => late.get(x) ?? 0)) + c.ids.reduce((n, x) => n + remainingOf(curSearch, x), 0) / total }))
          .sort((a, b) => b.h - a.h || byNumber(a.id, b.id))
          .slice(0, SHORTLIST);
        let best: { ids: string[]; e: Eval; g: number } | null = null;
        for (const c of shortlist) {
          const e = evaluate(drop(cur, c.ids), searchRuns);
          const g = gainOf(curSearch, e);
          if (g >= STEP_GAIN && (!best || g > best.g)) best = { ids: c.ids, e, g };
        }
        if (best) {
          picked = { ids: best.ids, tier, e: best.e };
          break;
        }
      }
      if (!picked) break;
      cur = drop(cur, picked.ids);
      for (const id of picked.ids) used.add(id);
      curSearch = picked.e;
      curFull = evaluate(cur, runs);
      steps.push({ added: picked.ids, tier: picked.tier, v: cur, e: curFull });
    }
  }
  const enoughAt = steps.findIndex((s) => s.e.probability >= conf);
  const enough = enoughAt < 0 ? null : enoughAt;

  // ── what the alternatives may hurt

  const before = new Map<string, { onTime: number | null; conflict: number | null }>();
  for (let i = 0; i < base.plan.n; i++) {
    const t = base.plan.tasks[i]!;
    if (t.external || scopeSet.has(t.id)) continue;
    const o = simTaskOdds(base.sims, i, today);
    before.set(t.id, { onTime: o.onTime, conflict: o.conflict });
  }
  const harmOf = (e: Eval, changes: readonly FitChange[]): FitHarm[] => {
    const moved = new Set(changes.map((c) => c.taskId));
    const out: FitHarm[] = [];
    for (const [id, b] of before) {
      if (moved.has(id)) continue;
      const i = e.index.get(id);
      if (i === undefined) continue;
      const a = simTaskOdds(e.sims, i, today);
      if (b.onTime != null && a.onTime != null && b.onTime - a.onTime >= HARM_STEP) out.push({ taskId: id, kind: 'late', before: b.onTime, after: a.onTime });
      if (b.conflict != null && a.conflict != null && a.conflict - b.conflict >= HARM_STEP) out.push({ taskId: id, kind: 'conflict', before: b.conflict, after: a.conflict });
    }
    return out.sort((x, y) => y.before - y.after - (x.before - x.after));
  };
  const finishOf = (e: Eval) => simQuantiles(e.finish, today, e.plan.horizon);
  const makeOption = (kind: FitOptionKind, changes: FitChange[], e: Eval, cost: number): FitOption => ({
    id: optionId(kind, changes, null),
    kind,
    changes,
    date: null,
    probability: e.probability,
    reaches: e.probability >= conf,
    finish: finishOf(e),
    harmed: harmOf(e, changes),
    cost: Math.round(cost * 10) / 10,
  });

  /**
   * Greedy by gain per cost until the confidence, then drop what turned out unneeded. Candidates
   * touch different tasks. Returns the set and its full-run evaluation.
   */
  interface Cand {
    key: string;
    cost: number;
    changes: FitChange[];
    apply: (v: Variant) => Variant;
    gain?: number;
  }
  const combine = (cands: Cand[], max: number): { picked: Cand[]; e: Eval } | null => {
    for (const c of cands) c.gain = gainOf(baseSearch, evaluate(c.apply(empty), searchRuns));
    const ranked = cands.filter((c) => c.gain! > GAIN_EPS).sort((a, b) => b.gain! / b.cost - a.gain! / a.cost);
    let picked: Cand[] = [];
    let cur = baseSearch;
    for (const c of ranked) {
      if (cur.probability >= conf + 0.015 || picked.length >= max) break;
      if (picked.some((p) => p.key === c.key)) continue;
      const e = evaluate([...picked, c].reduce((v, x) => x.apply(v), empty), searchRuns);
      if (gainOf(cur, e) > GAIN_EPS) {
        picked.push(c);
        cur = e;
      }
    }
    if (!picked.length) return null;
    const full = (set: Cand[]) => evaluate(set.reduce((v, x) => x.apply(v), empty), runs);
    let e = full(picked);
    if (e.probability >= conf) {
      for (const c of [...picked].sort((a, b) => b.cost - a.cost)) {
        if (picked.length === 1) break;
        const without = picked.filter((x) => x !== c);
        const w = full(without);
        if (w.probability >= conf) {
          picked = without;
          e = w;
        }
      }
    }
    return { picked, e };
  };

  const options: FitOption[] = [];
  if (!fits && work.length) {
    // Drop: the dial's shortest prefix that reaches the confidence, without steps it turned out not to need.
    if (steps.length > 1) {
      const upto = enough ?? steps.length - 1;
      let chosen = steps.slice(1, upto + 1);
      let e = steps[upto]!.e;
      const closed = (set: Step[]) => {
        const out = new Set(set.flatMap((s) => s.added));
        return [...out].every((id) => (succs.get(id) ?? []).every((s) => !scopeSet.has(s) || out.has(s)));
      };
      const stepCost = (s: Step) => s.added.reduce((n, id) => n + TIER_COST[byId.get(id)!.priority] + (COST.dropPerHour * remainingOf(base, id)) / 60, 0);
      if (enough != null) {
        for (const s of [...chosen].sort((a, b) => stepCost(b) - stepCost(a))) {
          if (chosen.length === 1) break;
          const without = chosen.filter((x) => x !== s);
          if (!closed(without)) continue;
          const w = evaluate(drop(empty, without.flatMap((x) => x.added)), runs);
          if (w.probability >= conf) {
            chosen = without;
            e = w;
          }
        }
      }
      const ids = chosen.flatMap((s) => s.added).sort(byNumber);
      if (ids.length && e.probability - base.probability >= 0.01) {
        options.push(makeOption('drop', ids.map(dropChange), e, chosen.reduce((n, s) => n + stepCost(s), 0)));
      }
    }

    // Defer: other work the same people would do first.
    const scopeQueues = new Set(work.flatMap((t) => t.queues));
    const competitors = own
      .filter(
        (t) =>
          t.projectId !== projectId &&
          isWork(t) &&
          !t.fixed &&
          !locked.has(t.id) &&
          !!t.dueDate &&
          t.dueDate <= target &&
          t.queues.some((q) => scopeQueues.has(q)) &&
          !(succs.get(t.id) ?? []).length,
      )
      .sort((a, b) => remainingOf(base, b.id) - remainingOf(base, a.id) || (a.number ?? 0) - (b.number ?? 0))
      .slice(0, 8);
    const deferred = combine(
      competitors.map((t) => {
        const to = afterTarget(t);
        const days = diffDays(to, t.dueDate!);
        return {
          key: t.id,
          cost: (COST.deferBase + COST.deferPerDay * days) * (t.priority === 3 ? 1.5 : 1) * (t.status === 'doing' ? 2 : 1),
          changes: [{ kind: 'defer', taskId: t.id, from: t.dueDate, to } as FitChange],
          apply: (v: Variant) => {
            const w = cloneVariant(v);
            w.due.set(t.id, to);
            return w;
          },
        };
      }),
      4,
    );
    if (deferred && deferred.e.probability - base.probability >= 0.01) {
      options.push(makeOption('defer', deferred.picked.flatMap((c) => c.changes), deferred.e, deferred.picked.reduce((n, c) => n + c.cost, 0)));
    }

    // Hand over: late scope work to a teammate with room.
    const people = input.assignable ?? [];
    if (people.length) {
      const late = lateShares(base);
      const load = new Map<string, number>();
      for (const t of own) for (const q of t.queues) load.set(q, (load.get(q) ?? 0) + remainingOf(base, t.id));
      const handable = work
        .filter((t) => roles.get(t.id) !== 'fixed' && !locked.has(t.id) && t.status === 'todo' && t.queues.length <= 1 && (late.get(t.id) ?? 0) >= 0.05)
        .sort((a, b) => (late.get(b.id) ?? 0) * remainingOf(base, b.id) - (late.get(a.id) ?? 0) * remainingOf(base, a.id))
        .slice(0, 3);
      const cands: Cand[] = [];
      for (const t of handable) {
        const from = t.queues.filter((q) => q !== UNASSIGNED);
        const who = people
          .filter((p) => !t.queues.includes(p))
          .sort((a, b) => (load.get(a) ?? 0) - (load.get(b) ?? 0))
          .slice(0, 3);
        for (const p of who) {
          cands.push({
            key: t.id,
            cost: COST.assign,
            changes: [{ kind: 'assign', taskId: t.id, from, to: [p] }],
            apply: (v) => {
              const w = cloneVariant(v);
              w.queues.set(t.id, [p]);
              return w;
            },
          });
        }
      }
      const handed = combine(cands, 3);
      if (handed && handed.e.probability - base.probability >= 0.01) {
        options.push(makeOption('assign', handed.picked.flatMap((c) => c.changes), handed.e, handed.picked.reduce((n, c) => n + c.cost, 0)));
      }
    }
  }

  // Date: the same work, a later date. The scope stays as it is, so the finish distribution answers directly.
  const earliestOff = base.q > base.plan.horizon ? null : base.q;
  const earliest = work.length ? (earliestOff === null ? null : addDays(today, Math.max(0, earliestOff))) : today;
  if (!fits && earliest && earliestOff !== null) {
    let ok = 0;
    for (const f of base.finish) if (f <= earliestOff) ok++;
    const days = Math.max(1, earliestOff - tOff);
    options.push({
      id: optionId('date', [], earliest),
      kind: 'date',
      changes: [],
      date: earliest,
      probability: ok / runs,
      reaches: true,
      finish: finishOf(base),
      harmed: [],
      cost: COST.dateBase + COST.datePerDay * days,
    });
  }
  const KIND_ORDER: Record<FitOptionKind, number> = { drop: 0, defer: 1, assign: 2, date: 3 };
  // The date is fixed and the scope gives: moving the date is the fallback, listed last.
  options.sort((a, b) => Number(a.kind === 'date') - Number(b.kind === 'date') || Number(b.reaches) - Number(a.reaches) || a.cost - b.cost || KIND_ORDER[a.kind] - KIND_ORDER[b.kind]);

  // ── per task, as things are

  const late = lateShares(base);
  const dropAt = new Map<string, number>();
  steps.forEach((s, k) => {
    for (const id of s.added) dropAt.set(id, k);
  });
  const tasks: FitTask[] = scope
    .map((t) => {
      const i = base.index.get(t.id);
      const o = i === undefined ? null : simTaskOdds(base.sims, i, today);
      return {
        taskId: t.id,
        priority: t.priority,
        role: roles.get(t.id)!,
        late: late.get(t.id) ?? 0,
        p85: o?.p85 ?? null,
        remainingMinutes: Math.round(remainingOf(base, t.id)),
        dropAt: dropAt.get(t.id) ?? null,
      };
    })
    .sort((a, b) => b.late - a.late || byNumber(a.taskId, b.taskId));

  return {
    today,
    projectId,
    target,
    confidence: conf,
    runs,
    scope: {
      open: scope.length,
      done: input.done ?? 0,
      later: laterIds.length,
      estimated: work.filter((t) => t.estimateMinutes != null).length,
      remainingMinutes: Math.round(work.reduce((n, t) => n + remainingOf(base, t.id), 0)),
    },
    laterIds,
    probability: base.probability,
    finish: finishOf(base),
    fits,
    earliest,
    tasks,
    ladder: steps.map((s) => ({
      taskIds: s.added,
      changes: s.added.map(dropChange),
      probability: s.e.probability,
      finish: finishOf(s.e),
      curve: curveOf(s.e.finish),
    })),
    enough,
    options,
  };
}

// ───────────────────────────── helpers for the apps

/** The changes the dial at `position` stands for (steps 1..position). */
export function fitDialChanges(report: Pick<FitReport, 'ladder'>, position: number): FitChange[] {
  return report.ladder.slice(1, Math.max(1, position + 1)).flatMap((s) => s.changes);
}

/** The tasks the dial at `position` drops. */
export function fitDialDropped(report: Pick<FitReport, 'ladder'>, position: number): Set<string> {
  return new Set(report.ladder.slice(1, Math.max(1, position + 1)).flatMap((s) => s.taskIds));
}

/** Read the odds of another date off a step's curve (days from today). */
export function fitOddsAt(curve: readonly number[], offset: number): number {
  if (!curve.length) return 1;
  let k = 0;
  while (k < curve.length && curve[k]! <= offset) k++;
  return k / curve.length;
}

/** The changes that put an applied set back (실행 취소). */
export function reverseFitChanges(changes: readonly FitChange[]): FitChange[] {
  return changes.map((c) => (c.kind === 'assign' ? { ...c, from: c.to, to: c.from } : { ...c, from: c.to, to: c.from })) as FitChange[];
}

// ───────────────────────────── words (shared by web, MCP and iOS copy)

export const FIT_OPTION_LABEL_KO: Record<FitOptionKind, string> = {
  drop: '빼기',
  defer: '미루기',
  assign: '담당자 바꾸기',
  date: '목표일 옮기기',
};

export const FIT_ROLE_LABEL_KO: Record<FitTaskRole, string> = {
  droppable: '뺄 수 있음',
  high: '우선순위 높음',
  fixed: '고정',
  locked: '보기 전용',
  needed: '꼭 필요한 작업이 기다림',
  event: '일정',
};
