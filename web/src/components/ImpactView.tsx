'use client';

import { formatShortKo, type DateSpan, type ImpactReport, type TaskImpact } from '@obelisk/core';
import { ImpactView as UiImpactView, type ImpactRow } from 'noon-ui';
import { useMemo } from 'react';
import { daysLabel } from '@/lib/format';
import { selectTask, useApp } from '@/lib/store';

export function impactHeadline(report: ImpactReport): { tone: 'ok' | 'warn' | 'danger'; text: string } {
  const { delayedCount: d, conflictCount: c, maxShiftDays: m, absorbedCount: a } = report.summary;
  if (!d && !c) {
    return { tone: 'ok', text: a ? `여유 시간이 흡수해서 다른 일정은 그대로예요` : `다른 일정에는 영향이 없어요` };
  }
  const parts: string[] = [];
  if (d) parts.push(`작업 ${d}개가 최대 ${daysLabel(m)} 밀려요`);
  if (c) parts.push(`고정 일정 ${c}개와 충돌해요`);
  return { tone: c ? 'danger' : 'warn', text: parts.join(' · ') };
}

function spanText(span: DateSpan) {
  const { startDate: a, dueDate: b } = span;
  if (a && b && a !== b) return `${formatShortKo(a)}–${formatShortKo(b).replace(/^\d+\//, '')}`;
  const one = b ?? a;
  return one ? formatShortKo(one) : '날짜 없음';
}

/** Depth-first order so every task sits right under the task that pushed it. */
function treeOrder(impacts: TaskImpact[]): TaskImpact[] {
  const byVia = new Map<string | null, TaskImpact[]>();
  const ids = new Set(impacts.map((i) => i.taskId));
  for (const im of impacts) {
    const key = im.viaId && ids.has(im.viaId) ? im.viaId : null;
    const list = byVia.get(key) ?? [];
    list.push(im);
    byVia.set(key, list);
  }
  const out: TaskImpact[] = [];
  const seen = new Set<string>();
  const visit = (im: TaskImpact) => {
    if (seen.has(im.taskId)) return;
    seen.add(im.taskId);
    out.push(im);
    for (const child of byVia.get(im.taskId) ?? []) visit(child);
  };
  for (const root of byVia.get(null) ?? []) visit(root);
  for (const im of impacts) visit(im);
  return out;
}

/* ───────── presentation: kind badge (what happens) + amount (by how much) */

function kindLabel(im: TaskImpact): string {
  switch (im.kind) {
    case 'root':
      return im.shiftDays > 0 ? '미룸' : im.shiftDays < 0 ? '당김' : '변경';
    case 'shifted':
      return '밀림';
    case 'conflict':
      return '충돌';
    case 'absorbed':
      return '흡수';
    case 'unscheduled':
      return '미정';
  }
}

function amountText(im: TaskImpact): string {
  switch (im.kind) {
    case 'root':
      return im.shiftDays >= 0 ? `+${daysLabel(im.shiftDays)}` : `−${daysLabel(-im.shiftDays)}`;
    case 'shifted':
      return `+${daysLabel(im.shiftDays)}`;
    case 'conflict':
      return `${daysLabel(im.overrunDays)} 초과`;
    case 'absorbed':
      return `여유 ${im.slackDays ?? 0}일 남음`;
    case 'unscheduled':
      return im.shiftDays ? `+${daysLabel(im.shiftDays)} 대기` : '대기 늘어남';
  }
}

export function ImpactView({
  report,
  hideRoot = false,
  compact = false,
  linkTasks = true,
}: {
  report: ImpactReport;
  hideRoot?: boolean;
  compact?: boolean;
  linkTasks?: boolean;
}) {
  const app = useApp();
  const projects = useMemo(() => new Map(app.projects.map((p) => [p.id, p])), [app.projects]);
  const minDepth = hideRoot ? 1 : 0;
  const { delayedCount, conflictCount, absorbedCount, projectSlips } = report.summary;
  const rows: ImpactRow[] = treeOrder(report.impacts)
    .filter((i) => !(hideRoot && i.kind === 'root'))
    .map((im) => ({
      id: im.taskId,
      number: im.number,
      title: im.title,
      kind: im.kind,
      depth: Math.max(0, im.depth - minDepth),
      label: kindLabel(im),
      amount: amountText(im),
      from: spanText(im.from),
      to: im.kind === 'shifted' || im.kind === 'root' ? spanText(im.to) : undefined,
    }));

  return (
    <UiImpactView
      headline={compact ? undefined : impactHeadline(report)}
      counts={compact ? undefined : { delayed: delayedCount, conflicts: conflictCount, absorbed: absorbedCount }}
      slips={projectSlips.map((p) => {
        const proj = projects.get(p.projectId);
        return {
          id: p.projectId,
          name: proj?.name ?? '프로젝트',
          color: proj?.color ?? 'slate',
          from: formatShortKo(p.from),
          to: formatShortKo(p.to),
          shift: `+${daysLabel(p.shiftDays)}`,
        };
      })}
      rows={rows}
      onSelectTask={linkTasks ? (id) => selectTask(id) : undefined}
    />
  );
}
