'use client';

import { addDays, diffDays, PRIORITY_LABEL_KO, startOfWeek, type ISODate, type Priority, type Task } from '@obelisk/core';
import { usePathname } from 'next/navigation';
import {
  Badge,
  ConfirmModal,
  ContextMenu,
  Icon,
  type ContextMenuEntry as MenuEntry,
  type ContextMenuItem as MenuItem,
  type IconName,
} from 'noon-ui';
import { useEffect, useState } from 'react';
import { previewFor, requestGroupChange, type TimedSpan } from '@/lib/reschedule';
import { clearPicks, getPicked } from '@/lib/selection';
import { canEdit, canWriteProject, selectTask, useApp } from '@/lib/store';
import {
  completeTasks,
  confirmTrash,
  copyTaskLinks,
  copyTasks,
  duplicateTasks,
  editableOnly,
  moveToProject,
  moveToToday,
  postponeTasks,
  renameTask,
  setPriority,
  trashTasks,
} from '@/lib/task-actions';
import { nextByDays } from '@/lib/timeline';
import { isApple, modCombo } from '@/lib/ui-helpers';
import { setUi, useUi } from '@/lib/ui-state';
import { DatePickerPanel } from './DatePicker';
import m from './TaskMenu.module.css';

/* The menu opened at a point (keys, submenus, placement, outside press) is noon-ui's ContextMenu;
   it and its entry types stay exported here under their old names for the pages that use them. */
export { ContextMenu, type MenuEntry, type MenuItem };

/* ───────────────────────────── the task menu */

const isActive = (t: Task) => t.status === 'todo' || t.status === 'doing';
const PRIORITIES: Priority[] = [3, 2, 1, 0];

const icon = (name: IconName) => <Icon name={name} size={16} />;

/** Moved so it ends on `day`, keeping its length; without dates, `day` becomes its due date. */
function endingOn(t: Task, day: ISODate): TimedSpan {
  const end = t.dueDate ?? t.startDate;
  return end ? nextByDays(t, 'move', diffDays(day, end)) : { startDate: null, dueDate: day };
}

/** What a postpone option would push, in the same words as the row's postpone menu. */
function ImpactBadge({ taskId, next }: { taskId: string; next: TimedSpan }) {
  const { delayedCount, conflictCount } = previewFor(taskId, next).report.summary;
  return (
    <Badge tone={conflictCount ? 'danger' : delayedCount ? 'warn' : 'ok'} className={m.effect}>
      {conflictCount ? `충돌 ${conflictCount}` : delayedCount ? `${delayedCount}개 밀림` : '영향 없음'}
    </Badge>
  );
}

/** The task context menu at `ui.taskMenu` (right-click on a row or a bar). Mounted once in AppShell. */
export function TaskMenuLayer() {
  const { taskMenu } = useUi();
  if (!taskMenu) return null;
  // A new right-click is a new menu: fresh highlight, fresh focus to return to.
  return <TaskMenu key={`${taskMenu.x},${taskMenu.y},${taskMenu.ids.join(',')}`} x={taskMenu.x} y={taskMenu.y} ids={taskMenu.ids} />;
}

function TaskMenu({ x, y, ids }: { x: number; y: number; ids: string[] }) {
  const app = useApp();
  const pathname = usePathname();
  const workspaceId = app.workspace?.id;
  // A menu belongs to the page and the space it was opened on.
  const [openedOn] = useState({ pathname, workspaceId });
  const list = ids.map((id) => app.tasks[id]).filter((t): t is Task => !!t);
  const stale = !list.length || pathname !== openedOn.pathname || workspaceId !== openedOn.workspaceId;
  useEffect(() => {
    if (stale) setUi({ taskMenu: null });
  }, [stale]);
  if (stale) return null;

  const n = list.length;
  const one = n === 1 ? list[0]! : null;
  const targets = list.map((t) => t.id);
  const editable = list.filter((t) => canEdit(t, app));
  const open = editable.filter(isActive);
  const dated = open.filter((t) => t.startDate || t.dueDate);
  const reopen = editable.length > 0 && editable.every((t) => t.status === 'done');
  const noEdit = !editable.length;
  const projects = app.projects.filter((p) => !p.archivedAt && canWriteProject(p.id, app)).sort((a, b) => a.position - b.position);
  const sameProject = list.every((t) => t.projectId === list[0]!.projectId) ? list[0]!.projectId : undefined;
  const samePriority = list.every((t) => t.priority === list[0]!.priority) ? list[0]!.priority : undefined;
  const picks = getPicked();
  const onPicks = picks.size > 0 && targets.every((id) => picks.has(id));

  /** Every open task ends on `day`, keeping its length (one undo, the impact dialog when others slip). */
  const endOn = (day: ISODate) => {
    const ok = new Set(editableOnly(targets).ok);
    const moves = list
      .filter((t) => ok.has(t.id) && isActive(t))
      .map((t) => ({ t, next: endingOn(t, day) }))
      .filter(({ t, next }) => next.startDate !== t.startDate || next.dueDate !== t.dueDate)
      .map(({ t, next }) => ({ taskId: t.id, next }));
    requestGroupChange(moves);
  };

  const moveTo = async (projectId: string | null) => {
    // A selection that moved to another project usually leaves this list, as from the selection bar.
    if ((await moveToProject(targets, projectId)) && onPicks) clearPicks();
  };

  const postponeSub = (): MenuEntry[] => {
    const nextMon = addDays(startOfWeek(app.today), 7);
    // One dated task: each option says what it would push, like the row's postpone menu.
    const single = one && dated.length === 1 ? one : null;
    const byDays = (id: string, label: string, days: number, key?: string): MenuItem => ({
      id,
      label,
      ...(key ? { hint: key.toUpperCase(), key } : {}),
      icon: icon('postpone'),
      disabled: !dated.length,
      aside: single ? <ImpactBadge taskId={single.id} next={nextByDays(single, 'move', days)} /> : undefined,
      run: () => postponeTasks(targets, days),
    });
    return [
      byDays('day', '하루', 1, 'p'),
      byDays('two', '이틀', 2),
      byDays('week', '일주일', 7),
      {
        id: 'monday',
        label: '다음 주 월요일',
        icon: icon('calendar'),
        aside: single ? <ImpactBadge taskId={single.id} next={endingOn(single, nextMon)} /> : undefined,
        run: () => endOn(nextMon),
      },
      'sep',
      {
        id: 'pick',
        label: '날짜 선택…',
        icon: icon('calendar'),
        panel: (close) => (
          <DatePickerPanel
            value={one?.dueDate ?? null}
            today={app.today}
            clearable={false}
            onPick={(d) => {
              close();
              if (d) endOn(d);
            }}
          />
        ),
      },
    ];
  };

  const prioritySub = (): MenuEntry[] =>
    PRIORITIES.map((p, i) => ({
      id: `priority-${p}`,
      label: PRIORITY_LABEL_KO[p],
      hint: String(i + 1),
      key: String(i + 1),
      icon: <span className={m.priorityDot} data-priority={p} aria-hidden="true" />,
      checked: samePriority === p,
      run: () => void setPriority(targets, p),
    }));

  const projectSub = (): MenuEntry[] => [
    { id: 'inbox', label: '인박스', icon: icon('inbox'), checked: sameProject === null, run: () => void moveTo(null) },
    ...(projects.length ? (['sep'] as const) : []),
    ...projects.map((p) => ({
      id: `project-${p.id}`,
      label: p.name,
      icon: <span className={m.swatch} style={{ background: `var(--c-${p.color})` }} aria-hidden="true" />,
      checked: sameProject === p.id,
      run: () => void moveTo(p.id),
    })),
  ];

  const entries: MenuEntry[] = [
    ...(n > 1 ? [{ title: `작업 ${n}개` }] : noEdit ? [{ title: '보기 전용 작업' }] : []),
    ...(one
      ? [
          {
            id: 'open',
            label: '열기',
            hint: '↵',
            icon: icon('arrowUpRight'),
            run: () => {
              if (getPicked().size) clearPicks();
              selectTask(one.id);
            },
          },
        ]
      : []),
    {
      id: 'complete',
      label: reopen ? '완료 취소' : '완료',
      hint: modCombo('↵'),
      icon: icon(reopen ? 'circle' : 'checkCircle'),
      disabled: !reopen && !open.length,
      run: () => void completeTasks(targets),
    },
    { id: 'today', label: '오늘로', hint: 'T', key: 't', icon: icon('sun'), disabled: !open.length, run: () => moveToToday(targets) },
    { id: 'postpone', label: '미루기', key: 'p', icon: icon('postpone'), disabled: !open.length, sub: postponeSub, subWidth: 280 },
    { id: 'priority', label: '우선순위', icon: icon('flag'), disabled: noEdit, sub: prioritySub, subWidth: 200 },
    { id: 'project', label: '프로젝트로 옮기기', icon: icon('folder'), disabled: noEdit, sub: projectSub, subWidth: 248 },
    'sep',
    ...(one ? [{ id: 'rename', label: '제목 바꾸기', hint: 'E', key: 'e', icon: icon('squarePen'), disabled: noEdit, run: () => renameTask(one.id) }] : []),
    {
      id: 'duplicate',
      label: '복제',
      hint: modCombo('D'),
      icon: icon('copy'),
      disabled: !list.some((t) => canWriteProject(t.projectId, app)),
      run: () => void duplicateTasks(targets),
    },
    { id: 'copy', label: '텍스트로 복사', hint: modCombo('C'), icon: icon('fileText'), run: () => void copyTasks(targets) },
    ...(one ? [{ id: 'link', label: '링크 복사', icon: icon('link'), run: () => void copyTaskLinks(targets) }] : []),
    'sep',
    {
      id: 'trash',
      label: '휴지통으로 옮기기',
      hint: isApple() ? '⌫' : 'Del',
      icon: icon('trash'),
      danger: true,
      disabled: noEdit,
      run: () => trashTasks(targets),
    },
  ];

  return <ContextMenu x={x} y={y} label={one ? `“${one.title}” 메뉴` : `작업 ${n}개 메뉴`} entries={entries} onClose={() => setUi({ taskMenu: null })} />;
}

/* ───────────────────────────── 10 or more to the trash */

/** A batch of 10 or more asks before it goes to the trash; fewer go at once with an undo toast. */
export function TrashConfirm() {
  const { confirmTrash: ids } = useUi();
  const n = ids?.length ?? 0;
  return (
    <ConfirmModal
      open={n > 0}
      onClose={() => setUi({ confirmTrash: null })}
      title={`작업 ${n}개를 휴지통으로 옮길까요?`}
      body="30일 동안 휴지통에 보관돼요. 그 안에는 언제든 되살릴 수 있어요."
      confirmLabel="휴지통으로 옮기기"
      onConfirm={() => void confirmTrash()}
    />
  );
}
