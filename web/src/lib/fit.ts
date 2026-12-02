'use client';

/**
 * Backward planning (역산 플래닝) in the browser: fetch what it takes for a project to be done by a
 * date, and apply a chosen set of changes with one undo entry. The search runs on the server
 * (core fit.ts); this keeps the last answer on screen while the next one is computed.
 */
import { reverseFitChanges, type FitChange, type FitReport, type ISODate, type Task } from '@obelisk/core';
import { useEffect, useMemo, useRef, useState } from 'react';
import { api, ApiError } from './api';
import { applyServerTasks, refresh, useApp } from './store';
import { scheduleKey } from './timeplan';
import { toast } from './toast';
import { notify, pushUndo } from './undo';

export const FIT_STALE_MESSAGE = '그 사이 작업이 바뀌었어요. 다시 계산했어요.';

export interface FitState {
  report: FitReport | null;
  loading: boolean;
  error: string | null;
}

/**
 * The report for `date` at `confidence`, recomputed (after a short pause) when either changes or any
 * open work in the space does: other projects share the same people, so their changes count too.
 */
export function useFit(projectId: string, date: ISODate | null, confidence: number, enabled = true): FitState {
  const [state, setState] = useState<FitState>({ report: null, loading: false, error: null });
  const app = useApp();
  const space = useMemo(() => (app.status === 'ready' ? scheduleKey() : ''), [app]);
  const key = enabled && date && space ? `${projectId}|${date}|${confidence}|${space}` : '';
  const seq = useRef(0);
  useEffect(() => {
    if (!key || !date) return;
    const n = ++seq.current;
    setState((s) => ({ ...s, loading: true }));
    const id = window.setTimeout(async () => {
      try {
        const { report } = await api<{ report: FitReport }>('GET', `/api/projects/${projectId}/fit?date=${date}&confidence=${confidence}`);
        if (n === seq.current) setState({ report, loading: false, error: null });
      } catch (e) {
        if (n === seq.current) setState((s) => ({ ...s, loading: false, error: e instanceof ApiError ? e.message : '계산하지 못했어요' }));
      }
    }, 250);
    return () => window.clearTimeout(id);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return state;
}

type Body = { date: ISODate; confidence: number; changes: FitChange[]; undo?: boolean };

const STALE: Record<'apply' | 'undo' | 'redo', string> = {
  apply: FIT_STALE_MESSAGE,
  undo: '그 사이 작업이 바뀌어서 되돌리지 못했어요',
  redo: '그 사이 작업이 바뀌어서 다시 적용하지 못했어요',
};

/** One POST; false (after saying why) when the server refused. A stale `from` reloads the space. */
async function send(projectId: string, body: Body, mode: keyof typeof STALE): Promise<boolean> {
  try {
    const { tasks } = await api<{ tasks: Task[] }>('POST', `/api/projects/${projectId}/fit/apply`, body);
    applyServerTasks(tasks);
    return true;
  } catch (e) {
    if (e instanceof ApiError && e.status === 409) {
      toast.error(STALE[mode]);
      void refresh();
    } else {
      toast.error(e instanceof ApiError ? e.message : '변경 사항을 저장하지 못했습니다');
    }
    return false;
  }
}

/**
 * Apply changes exactly as the report offered them. ⌘Z and the toast's 실행 취소 put every task
 * back (dates and assignees), refused as a whole if anything moved on in between.
 */
export async function applyFit(projectId: string, body: Omit<Body, 'undo'>): Promise<boolean> {
  if (!body.changes.length) return false;
  if (!(await send(projectId, body, 'apply'))) return false;
  const back: Body = { ...body, changes: reverseFitChanges(body.changes), undo: true };
  const n = new Set(body.changes.map((c) => c.taskId)).size;
  const entry = pushUndo({
    label: `날짜에 맞추기 · 작업 ${n}개`,
    undo: () => send(projectId, back, 'undo'),
    redo: () => send(projectId, body, 'redo'),
  });
  notify(`작업 ${n}개에 적용했어요`, entry);
  return true;
}
