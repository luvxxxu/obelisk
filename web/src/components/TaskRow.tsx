'use client';

import { addDays, diffDays, formatDurationKo, startOfWeek, type ISODate, type Task } from '@obelisk/core';
import { memo, useMemo, useRef, useState } from 'react';
import {
  TASK_ROW_COMPLETE_MS,
  Badge,
  Checkbox as CheckboxView,
  IconButton,
  Icon,
  isEnter,
  MenuItem,
  MenuLabel,
  MenuSeparator,
  Popover,
  TaskRow as TaskRowView,
  TaskRowTitleInput,
  tip,
  type TaskRowDate,
} from 'noon-ui';
import { useClock } from '@/lib/clock';
import { dateTone, dueSoonLabel, overdueLabel, spanLabel, timeLabel } from '@/lib/format';
import { previewFor, requestDateChange } from '@/lib/reschedule';
import { clearPicks, getPicked, pickableRowIds, pickRange, togglePick, useIsPicked } from '@/lib/selection';
import { keyLetter } from '@/lib/shortcuts';
import { canEdit, getState, memberAvatar, memberName, selectTask, toggleDone, updateTask, useApp } from '@/lib/store';
import { actionTargets, completeTasks } from '@/lib/task-actions';
import { useElapsed, useRunning } from '@/lib/timeplan';
import { setUi, useUi } from '@/lib/ui-state';
import { DatePickerPanel } from './DatePicker';
import s from './TaskRow.module.css';

export function shiftSpan(t: Pick<Task, 'startDate' | 'dueDate'>, days: number) {
  return {
    startDate: t.startDate ? addDays(t.startDate, days) : null,
    dueDate: t.dueDate ? addDays(t.dueDate, days) : null,
  };
}

/** Move a task so it finishes on `target`, keeping its length. */
export function spanEndingOn(t: Pick<Task, 'startDate' | 'dueDate'>, target: ISODate) {
  const anchor = t.dueDate ?? t.startDate;
  if (!anchor) return { startDate: null, dueDate: target };
  return shiftSpan(t, diffDays(target, anchor));
}

/**
 * Round task checkbox (noon-ui's Checkbox) for a task. Priority tints the ring, "doing" shows a
 * half-filled disc, done is filled. `animate` plays the completion once.
 */
export function Checkbox({
  task,
  onToggle,
  size = 18,
  animate = false,
  disabled = false,
}: {
  task: Pick<Task, 'status' | 'priority'>;
  onToggle: () => void;
  size?: number;
  /** Read-only task: shown, but can't be ticked. */
  disabled?: boolean;
  /** Play the subtle completion animation (used while a row is completing). */
  animate?: boolean;
}) {
  return (
    <CheckboxView
      status={task.status}
      priority={task.priority}
      onToggle={onToggle}
      size={size}
      animate={animate}
      disabled={disabled}
    />
  );
}

function PostponeMenu({ task, onClose }: { task: Task; onClose: () => void }) {
  const { today } = useApp();
  const [picking, setPicking] = useState(false);
  const anchor = task.dueDate ?? task.startDate;

  const options = useMemo(() => {
    if (!anchor) return [];
    const nextMon = addDays(startOfWeek(today), 7);
    const base = anchor < today ? today : anchor;
    const list = [
      { label: anchor < today ? '오늘로' : '하루 미루기', next: anchor < today ? spanEndingOn(task, today) : shiftSpan(task, 1) },
      { label: '이틀 미루기', next: spanEndingOn(task, addDays(base, 2)) },
      { label: '일주일 미루기', next: spanEndingOn(task, addDays(base, 7)) },
      { label: '다음 주 월요일', next: spanEndingOn(task, nextMon) },
    ];
    return list
      .filter((o) => (o.next.dueDate ?? o.next.startDate) !== anchor)
      .map((o) => {
        const p = previewFor(task.id, o.next);
        return { ...o, delayed: p.report.summary.delayedCount, conflicts: p.report.summary.conflictCount };
      });
  }, [task, anchor, today]);

  if (picking || !anchor) {
    return (
      <DatePickerPanel
        value={task.dueDate}
        today={today}
        clearable={false}
        onPick={(d) => {
          if (d) requestDateChange(task.id, spanEndingOn(task, d));
          onClose();
        }}
      />
    );
  }

  return (
    <div className={s.postponeMenu}>
      <MenuLabel>미루면 어떻게 될까요?</MenuLabel>
      {options.map((o) => (
        <MenuItem
          key={o.label}
          onClick={() => {
            requestDateChange(task.id, o.next);
            onClose();
          }}
        >
          <Icon name="postpone" size={16} />
          {o.label}
          <Badge className={s.effect} tone={o.conflicts ? 'danger' : o.delayed ? 'warn' : 'ok'}>
            {o.conflicts ? `충돌 ${o.conflicts}` : o.delayed ? `${o.delayed}개 밀림` : '영향 없음'}
          </Badge>
        </MenuItem>
      ))}
      <MenuSeparator />
      <MenuItem onClick={() => setPicking(true)}>
        <Icon name="calendar" size={16} />
        날짜 선택…
      </MenuItem>
    </div>
  );
}

/**
 * E / F2: the title becomes a field in place. Enter or leaving it saves (one 제목 변경 undo step),
 * Esc puts the old title back; an empty title is not saved.
 */
function RenameField({ task, onDone }: { task: Task; onDone: (backToRow: boolean) => void }) {
  const [value, setValue] = useState(task.title);
  const finished = useRef(false);

  const finish = (save: boolean, backToRow: boolean) => {
    if (finished.current) return;
    finished.current = true;
    const title = value.trim();
    setUi({ renaming: null });
    if (save && title && title !== task.title) void updateTask(task.id, { title });
    onDone(backToRow);
  };

  return (
    // The row opens the task on click; inside the field a click only moves the caret.
    <TaskRowTitleInput
      value={value}
      maxLength={500}
      autoFocus
      aria-label="작업 제목"
      onFocus={(e) => e.currentTarget.select()}
      onChange={(e) => setValue(e.target.value)}
      onKeyDown={(e) => {
        if (isEnter(e)) {
          e.preventDefault();
          finish(true, true);
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          finish(false, true);
        }
      }}
      onBlur={() => finish(true, false)}
    />
  );
}

/**
 * A task in a list: reads the store, the selection, the clock and the running timer, formats the
 * labels, and draws noon-ui's TaskRow. Click opens it (⌘/Ctrl picks, Shift picks a range);
 * Enter opens, x / Space completes (all picks when there are some).
 */
export const TaskRow = memo(function TaskRow({
  task,
  showProject = true,
  showDate = true,
}: {
  task: Task;
  showProject?: boolean;
  /** 'time': a day group already names the date, so show only the time (if any). */
  showDate?: boolean | 'time';
}) {
  const app = useApp();
  const { today, deps, tasks, projects, selectedTaskId } = app;
  const [completing, setCompleting] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const postponeRef = useRef<HTMLButtonElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);
  const picked = useIsPicked(task.id);
  const { renaming, taskMenu } = useUi();
  const isRenaming = renaming === task.id;
  // Right-clicked on its own (not as one of the picks): ringed while its menu is open.
  const menuOnRow = taskMenu?.ids.length === 1 && taskMenu.ids[0] === task.id;

  const project = showProject && task.projectId ? projects.find((p) => p.id === task.projectId) : null;
  const waitingOn = deps.filter((d) => {
    if (d.taskId !== task.id) return false;
    const b = tasks[d.dependsOnId];
    return b && (b.status === 'todo' || b.status === 'doing');
  }).length;
  const blocking = deps.filter((d) => {
    if (d.dependsOnId !== task.id) return false;
    const n = tasks[d.taskId];
    return n && (n.status === 'todo' || n.status === 'doing');
  }).length;

  // Only rows with a time need the minute tick ("40분 남음", "10분 지남").
  const now = useClock(!!(task.dueTime || task.startTime));
  const tone = dateTone(task, today, now);
  const label = showDate === 'time' ? timeLabel(task) : showDate ? spanLabel(task, today) : null;
  const soon = label && tone !== 'overdue' && now.date === today ? dueSoonLabel(task, now) : null;
  const active = task.status === 'todo' || task.status === 'doing';
  const running = useRunning();
  const runningHere = running?.task.id === task.id;
  const elapsed = useElapsed(runningHere ? running.entry.startedAt : null);
  const editable = canEdit(task, app);
  const canPostpone = editable && active && !!(task.dueDate || task.startDate);
  const org = app.workspace?.kind === 'org';
  const assignees = org
    ? task.assigneeIds.map((id) => ({ id, name: memberName(id, app) ?? '전 멤버', src: memberAvatar(id, app) }))
    : [];

  const date: TaskRowDate | null = label
    ? {
        label: tone === 'overdue' && task.dueDate ? overdueLabel(task.dueDate, today, task.dueTime, now) : (soon ?? label),
        tone: soon ? 'imminent' : tone,
        // A relative label ("3일 지남", "40분 남음") names the date in its tooltip.
        full: soon || tone === 'overdue' ? label : null,
      }
    : null;
  const estimate = (task.estimateMinutes ?? 0) > 0 ? task.estimateMinutes! : null;

  const complete = () => {
    if (task.status === 'done' || !editable) return void toggleDone(task.id);
    setCompleting(true);
    window.setTimeout(() => {
      void toggleDone(task.id).finally(() => setCompleting(false));
    }, TASK_ROW_COMPLETE_MS);
  };

  return (
    <TaskRowView
      ref={rowRef}
      id={task.id}
      title={task.title}
      status={task.status}
      priority={task.priority}
      completing={completing}
      selected={selectedTaskId === task.id}
      picked={picked}
      context={menuOnRow}
      readOnly={!editable}
      // The one row that can edit its title in place (E / F2, 제목 바꾸기); others open the panel.
      renamable
      titleEditor={isRenaming ? <RenameField task={task} onDone={(backToRow) => backToRow && rowRef.current?.focus()} /> : null}
      hasNotes={!!task.notes}
      date={date}
      fixed={task.fixed}
      waitingOn={active ? waitingOn : 0}
      blocking={active ? blocking : 0}
      timer={
        runningHere
          ? `${formatDurationKo(task.actualMinutes + Math.floor(elapsed / 60) || 1)}${estimate ? ` / ${formatDurationKo(estimate)}` : ''}`
          : null
      }
      estimate={
        estimate && active
          ? {
              label: `${task.actualMinutes ? `${formatDurationKo(task.actualMinutes)} / ` : ''}${formatDurationKo(estimate)}`,
              tip: task.actualMinutes ? `예상 ${formatDurationKo(estimate)} · 지금까지 ${formatDurationKo(task.actualMinutes)}` : null,
            }
          : null
      }
      postponed={task.postponedCount > 1 && active ? task.postponedCount : 0}
      project={project ? { name: project.name, color: project.color } : null}
      assignees={assignees}
      actionsOpen={menuOpen}
      actions={
        <>
          {canPostpone && (
            <IconButton
              ref={postponeRef}
              aria-label="미루기 (영향 미리보기)"
              aria-haspopup="dialog"
              aria-expanded={menuOpen}
              active={menuOpen}
              {...tip('미루기', { side: 'top', meta: '영향 미리보기' })}
              onClick={(e) => {
                e.stopPropagation();
                setMenuOpen((o) => !o);
              }}
            >
              <Icon name="postpone" size={15} />
            </IconButton>
          )}
          {/* Mounted whatever canPostpone says, as before: if the task stops being postponable while
              the menu is open, the next outside press still closes it and resets menuOpen. */}
          <Popover anchor={postponeRef} open={menuOpen} onClose={() => setMenuOpen(false)} align="end">
            <div onClick={(e) => e.stopPropagation()}>
              <PostponeMenu task={task} onClose={() => setMenuOpen(false)} />
            </div>
          </Popover>
        </>
      }
      onToggle={complete}
      onOpen={() => selectTask(task.id)}
      // Shift would otherwise extend a text selection across the rows.
      onMouseDown={(e) => e.shiftKey && e.preventDefault()}
      onClick={(e) => {
        // Shift: a range from the last row picked; ⌘/Ctrl: one row in or out. A plain click opens it.
        if (e.shiftKey) return pickRange(pickableRowIds(), task.id);
        if (e.metaKey || e.ctrlKey) return togglePick(task.id);
        if (getPicked().size) clearPicks();
        selectTask(task.id);
      }}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget || e.altKey || e.metaKey || e.ctrlKey) return;
        if (e.key === 'Enter') selectTask(task.id);
        if ((keyLetter(e) === 'x' && !e.shiftKey) || e.key === ' ') {
          e.preventDefault();
          // With tasks picked the key acts on all of them (the shell's x does the same off the rows).
          const tasks = getState().tasks;
          if ([...getPicked()].some((id) => tasks[id])) void completeTasks(actionTargets());
          else complete();
        }
      }}
    />
  );
});
