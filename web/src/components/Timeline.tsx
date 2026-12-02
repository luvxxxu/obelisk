'use client';

import type { Task } from '@obelisk/core';
import { Timeline as TimelineView, TimelineScale, type TimelineMarker, type TimelineMove, type TimelinePreview, type TimelineRow } from 'noon-ui';
import { useCallback, useLayoutEffect, useMemo, useState } from 'react';
import { useClock } from '@/lib/clock';
import { previewFor, previewGroup, requestDateChange, requestGroupChange } from '@/lib/reschedule';
import { clearPicks, setPicked, togglePick, useInlineBar, usePicked, useSelectAll } from '@/lib/selection';
import { selectTask, useApp } from '@/lib/store';
import { openTaskMenu } from '@/lib/task-actions';
import { useUi } from '@/lib/ui-state';
import { BulkBar } from './BulkBar';

/**
 * The project timeline: noon-ui's <Timeline> wired to the store. Drawing, zoom and drag gestures
 * live in the package; this file decides what a click, a drag or a right-click does to the tasks.
 */

const SCALE_KEY = 'obelisk-timeline-scale';

function readScale(): number {
  try {
    const v = Number(localStorage.getItem(SCALE_KEY));
    return v ? TimelineScale.clamp(v) : TimelineScale.default;
  } catch {
    return TimelineScale.default;
  }
}

function saveScale(v: number) {
  try {
    localStorage.setItem(SCALE_KEY, String(Math.round(v)));
  } catch {}
}

/** What a drag would push or break: one task through the delay model, or the picked group moving together. */
function movePreview(moves: TimelineMove[]): TimelinePreview | null {
  const first = moves[0];
  if (!first) return null;
  return (moves.length === 1 ? previewFor(first.taskId, first.next) : previewGroup(moves)).report;
}

function commitMove(moves: TimelineMove[]) {
  if (moves.length > 1) requestGroupChange(moves);
  else if (moves[0]) requestDateChange(moves[0].taskId, moves[0].next);
}

/** Plain click opens the task alone; Shift / ⌘ / Ctrl adds or removes it from the picks. */
function selectFromTimeline(id: string, { toggle }: { toggle: boolean }) {
  if (toggle) togglePick(id);
  else {
    clearPicks();
    selectTask(id);
  }
}

const closePanel = () => selectTask(null);

export function Timeline({
  tasks,
  emptyHint,
  dimmed,
  marker = null,
}: {
  tasks: Task[];
  emptyHint?: string;
  /** Rows to fade (backward planning: what the dial would move past the target). */
  dimmed?: ReadonlySet<string>;
  /** A day to mark with a line (the target date). */
  marker?: TimelineMarker | null;
}) {
  const app = useApp();
  const { today, deps, projects } = app;
  const picked = usePicked();
  useInlineBar();

  // Zoom (pixels per day), saved per browser. Read before the first scroll so "today" lands in the right place.
  const [scale, setScale] = useState<number>(TimelineScale.default);
  useLayoutEffect(() => setScale(readScale()), []);
  const onScaleChange = useCallback((v: number) => {
    setScale(v);
    saveScale(v);
  }, []);
  // The minute tick only matters at hour scale (the "now" line).
  const clock = useClock(scale >= TimelineScale.hour);

  const rows = useMemo<TimelineRow[]>(() => {
    const colors = new Map(projects.map((p) => [p.id, p.color]));
    return tasks.map((t) => ({
      id: t.id,
      title: t.title,
      number: t.number,
      startDate: t.startDate,
      dueDate: t.dueDate,
      startTime: t.startTime,
      dueTime: t.dueTime,
      done: t.status === 'done',
      canceled: t.status === 'canceled',
      fixed: t.fixed,
      color: t.projectId ? (colors.get(t.projectId) ?? null) : null,
      dimmed: dimmed?.has(t.id) ?? false,
    }));
  }, [tasks, projects, dimmed]);

  // ⌘A here: there are no list rows, so the bars on the timeline are what "all" means.
  useSelectAll(() => tasks.filter((t) => t.startDate || t.dueDate).map((t) => t.id));

  // Right-click on a bar or its label: the menu for the picks when it is one of them, else for it alone.
  const { taskMenu } = useUi();
  const contextId = taskMenu?.ids.length === 1 ? taskMenu.ids[0]! : null;
  const onTaskMenu = (id: string, x: number, y: number) => {
    const ids = picked.has(id) ? [...picked].filter((p) => app.tasks[p]) : [id];
    openTaskMenu(x, y, ids);
  };

  return (
    <TimelineView
      rows={rows}
      today={today}
      now={clock}
      dependencies={deps}
      selectedId={app.selectedTaskId}
      picked={picked}
      contextId={contextId}
      scale={scale}
      onScaleChange={onScaleChange}
      getMovePreview={movePreview}
      onMove={commitMove}
      onSelectTask={selectFromTimeline}
      onOpenTask={selectTask}
      onTaskMenu={onTaskMenu}
      onPickChange={setPicked}
      onClearPicks={clearPicks}
      onBoxStart={closePanel}
      emptyHint={emptyHint}
      marker={marker}
      actionBar={[...picked].some((id) => app.tasks[id]) ? <BulkBar variant="inline" /> : undefined}
    />
  );
}
