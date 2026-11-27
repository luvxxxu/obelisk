'use client';

import type { Task } from '@obelisk/core';
import { PageHeader, TaskGroup as Group, type IconName, type TaskGroupTone } from 'noon-ui';
import { useState, type ReactNode } from 'react';
import { unpick } from '@/lib/selection';
import { TaskRow } from './TaskRow';

export { EmptyState, Page } from 'noon-ui';

/**
 * Page header: a 28px title, one muted line under it, actions on the right of the title row.
 * No page icon — the sidebar already says where you are. `subtitle` and `description` are aliases.
 * (`icon`, `iconColor` and `logo` are accepted for compatibility and ignored.)
 */
export function ViewHeader({
  title,
  subtitle,
  description,
  actions,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  description?: ReactNode;
  icon?: IconName;
  iconColor?: string;
  logo?: boolean;
  /** @deprecated */
  showIcon?: boolean;
  actions?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <PageHeader title={title} description={description ?? subtitle} actions={actions}>
      {children}
    </PageHeader>
  );
}

/** A titled group of the app's task rows (noon-ui's TaskGroup with TaskRows in it). */
export function TaskGroup({
  title,
  tasks,
  tone,
  showProject = true,
  showDate = true,
  collapsible = false,
  defaultCollapsed = false,
  aside,
  empty,
}: {
  title?: ReactNode;
  tasks: Task[];
  tone?: TaskGroupTone;
  showProject?: boolean;
  showDate?: boolean;
  collapsible?: boolean;
  defaultCollapsed?: boolean;
  aside?: ReactNode;
  empty?: ReactNode;
}) {
  // Held here, not in the group, so a group that empties and fills again stays as it was left.
  const [collapsed, setCollapsed] = useState(defaultCollapsed);
  if (!tasks.length && !empty) return null;
  return (
    <Group
      title={title}
      count={tasks.length}
      tone={tone}
      collapsible={collapsible}
      collapsed={collapsed}
      onCollapsedChange={(next) => {
        // Folding a group lets go of its picked rows, as Finder does: a shortcut must not act on rows out of sight.
        if (next) unpick(tasks.map((t) => t.id));
        setCollapsed(next);
      }}
      aside={aside}
      empty={empty}
    >
      {tasks.map((t) => (
        <TaskRow key={t.id} task={t} showProject={showProject} showDate={showDate} />
      ))}
    </Group>
  );
}
