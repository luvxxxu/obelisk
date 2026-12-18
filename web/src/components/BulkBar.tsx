'use client';

import { PRIORITY_LABEL_KO, type Priority, type Task } from '@obelisk/core';
import { DropdownMenu, Icon, SelectionBar, SelectionBarButton, SelectionBarDock, type ContextMenuEntry } from 'noon-ui';
import { useState } from 'react';
import { clearPicks, usePicked } from '@/lib/selection';
import { canWriteProject, useApp } from '@/lib/store';
import { completeTasks, moveToProject, moveToToday, postponeTasks, setPriority as setPriorityOf, trashTasks } from '@/lib/task-actions';
import { isApple, modCombo } from '@/lib/ui-helpers';
import s from './BulkBar.module.css';

const isActive = (t: Task) => t.status === 'todo' || t.status === 'doing';
const PRIORITIES: Priority[] = [3, 2, 1, 0];

/* The bar's frame, its buttons and the bottom dock are noon-ui's SelectionBar, SelectionBarButton and
   SelectionBarDock; these names stay for the pages that use them (the trash). */

/** The frame every selection bar shares: how many are picked, the actions, and 선택 해제 (Esc). */
export const PickBar = SelectionBar;

/** One action of a selection bar; the tooltip names it with its key. */
export const BarButton = SelectionBarButton;

/** Pins a selection bar to the bottom of the main column, with room under the list so it never covers the last rows. */
export const Dock = SelectionBarDock;

/**
 * What can be done to the picked tasks at once: 완료, 오늘로, 하루 미루기, 프로젝트, 우선순위, 삭제.
 * `inline` sits in the timeline's legend row; `floating` hovers at the bottom of a list page.
 */
export function BulkBar({ variant }: { variant: 'inline' | 'floating' }) {
  const app = useApp();
  const picked = usePicked();
  const [menu, setMenu] = useState<'project' | 'priority' | null>(null);

  const list = [...picked].map((id) => app.tasks[id]).filter((t): t is Task => !!t);
  if (!list.length) return null;
  const active = list.filter(isActive);
  const dated = active.filter((t) => t.startDate || t.dueDate);
  const projects = app.projects.filter((p) => !p.archivedAt && canWriteProject(p.id, app));
  const sameProject = list.every((t) => t.projectId === list[0]!.projectId) ? list[0]!.projectId : undefined;
  const samePriority = list.every((t) => t.priority === list[0]!.priority) ? list[0]!.priority : undefined;
  const n = list.length;
  const ids = list.map((t) => t.id);

  // The shared commands (lib/task-actions) do the work, so the bar, the keys and the menu take the same ⌘Z.
  const complete = async () => {
    if (!active.length) return;
    await completeTasks(active.map((t) => t.id));
    clearPicks();
  };

  const moveTo = async (projectId: string | null) => {
    // They usually leave the list on screen, so the selection goes with them (kept when nothing moved).
    if (await moveToProject(ids, projectId)) clearPicks();
  };

  const setPriority = async (priority: Priority) => {
    await setPriorityOf(ids, priority);
  };

  const projectEntries = (): ContextMenuEntry[] => [
    { title: '프로젝트로 옮기기' },
    {
      id: 'inbox',
      label: '인박스 (프로젝트 없음)',
      icon: <Icon name="inbox" size={16} />,
      checked: sameProject === null,
      run: () => void moveTo(null),
    },
    ...(projects.length ? (['sep'] as const) : []),
    ...projects.map((p) => ({
      id: `project-${p.id}`,
      label: p.name,
      icon: <span className={s.swatch} style={{ background: `var(--c-${p.color})` }} aria-hidden="true" />,
      checked: sameProject === p.id,
      run: () => void moveTo(p.id),
    })),
  ];

  const priorityEntries = (): ContextMenuEntry[] => [
    { title: '우선순위' },
    ...PRIORITIES.map((p, i) => ({
      id: `priority-${p}`,
      label: PRIORITY_LABEL_KO[p],
      hint: String(i + 1),
      key: String(i + 1),
      icon: <span className={s.priorityDot} data-priority={p} aria-hidden="true" />,
      checked: samePriority === p,
      run: () => void setPriority(p),
    })),
  ];

  const some = (k: number) => (k < n ? `열린 작업 ${k}개만` : null);

  return (
    <SelectionBar variant={variant} count={n} label="고른 작업" full onClear={clearPicks}>
      <SelectionBarButton
        icon="check"
        label="완료"
        kbd={modCombo('↵')}
        disabled={!active.length}
        note={active.length ? some(active.length) : '이미 끝난 작업이에요'}
        onClick={() => void complete()}
      />
      <SelectionBarButton
        icon="sun"
        label="오늘로"
        kbd="T"
        disabled={!active.length}
        note={active.length ? some(active.length) : '이미 끝난 작업이에요'}
        onClick={() => moveToToday(ids)}
      />
      <SelectionBarButton
        icon="postpone"
        label="하루 미루기"
        kbd="P"
        disabled={!dated.length}
        note={dated.length ? (dated.length < n ? `날짜가 있는 ${dated.length}개만` : null) : '날짜가 있는 작업이 없어요'}
        onClick={() => postponeTasks(ids)}
      />
      {/* The menu opens and closes itself; `open` only gives the button its caret and pressed look. */}
      <DropdownMenu label="프로젝트로 옮기기" width={240} entries={projectEntries} onOpenChange={(o) => setMenu(o ? 'project' : null)}>
        <SelectionBarButton
          icon="folder"
          label="프로젝트"
          name="프로젝트로 옮기기"
          // Only list rows can be dragged onto the sidebar; the timeline's bars move dates instead.
          note={variant === 'floating' ? '사이드바의 프로젝트에 끌어다 놓아도 돼요' : null}
          open={menu === 'project'}
          onClick={() => {}}
        />
      </DropdownMenu>
      <DropdownMenu label="우선순위 바꾸기" width={200} entries={priorityEntries} onOpenChange={(o) => setMenu(o ? 'priority' : null)}>
        <SelectionBarButton icon="flag" label="우선순위" name="우선순위 바꾸기" kbd="1~4" open={menu === 'priority'} onClick={() => {}} />
      </DropdownMenu>
      <SelectionBarButton icon="trash" label="삭제" name="휴지통으로 옮기기" kbd={isApple() ? '⌫' : 'Del'} danger onClick={() => trashTasks(ids)} />

    </SelectionBar>
  );
}

/** The floating bar for list pages. */
export function SelectionDock({ hidden }: { hidden: boolean }) {
  const picked = usePicked();
  const { tasks } = useApp();
  const shown = !hidden && [...picked].some((id) => tasks[id]);
  if (!shown) return null;
  return (
    <SelectionBarDock>
      <BulkBar variant="floating" />
    </SelectionBarDock>
  );
}
