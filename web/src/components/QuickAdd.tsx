'use client';

import {
  formatDurationKo,
  formatRelativeKo,
  formatShortKo,
  formatTimeKo,
  formatTimeRangeKo,
  matchProject,
  parseQuickAdd,
  PRIORITY_LABEL_KO,
  JEV_CONFIDENT,
  percentKo,
  type CommitResponse,
  type ISODate,
  type Priority,
  type QuickAddKind,
  type TriageSuggestion,
} from '@obelisk/core';
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import {
  QuickAddChips,
  QuickAddComposer,
  QuickAddField,
  QuickAddJevRow,
  QuickAddSyntaxHelp,
  type BadgeTone,
  type QuickAddChipData,
  type QuickAddJevOffer,
} from 'noon-ui';
import { useClock } from '@/lib/clock';
import { fetchTriage, useJev } from '@/lib/jev';
import { canWriteProject, createProject, createTask, useApp } from '@/lib/store';
import { peekCommit } from '@/lib/timeplan';
import { toast } from '@/lib/toast';
import { setUi } from '@/lib/ui-state';
import { oddsTone } from './TimeTracking';

type JevKind = 'project' | 'priority' | 'fixed';

export interface QuickAddHandle {
  focus: () => void;
}

/**
 * Natural-language task capture. Type "보고서 내일 #업무 !높음" and the chips
 * below show exactly what will be understood; click a chip to keep it as text.
 */
export const QuickAdd = forwardRef<
  QuickAddHandle,
  {
    projectId?: string | null;
    defaultDueDate?: ISODate | null;
    /** Assign new tasks to this member (e.g. yourself on 내 작업). */
    defaultAssigneeId?: string | null;
    placeholder?: string;
    autoFocus?: boolean;
    onCreated?: () => void;
    variant?: 'inline' | 'modal';
  }
>(function QuickAdd({ projectId, defaultDueDate, defaultAssigneeId, placeholder, autoFocus, onCreated, variant = 'inline' }, ref) {
  const { today, projects } = useApp();
  const [value, setValue] = useState('');
  const [disabled, setDisabled] = useState<QuickAddKind[]>([]);
  const [busy, setBusy] = useState(false);
  const [focused, setFocused] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useImperativeHandle(ref, () => ({ focus: () => input.current?.focus() }));

  // Read once per keystroke: "3시" alone means the next 3 o'clock, so it needs the time now.
  const clock = useClock(false);
  const nowMinutes = clock.date === today ? clock.minutes : null;
  const parsed = useMemo(() => parseQuickAdd(value, today, { disabled, nowMinutes }), [value, today, disabled, nowMinutes]);
  const activeProjects = projects.filter((p) => !p.archivedAt);
  const matched = parsed.projectName ? matchProject(activeProjects, parsed.projectName) : null;

  // ── Jev triage: suggest project / priority / fixed for what the text leaves open.
  const jev = useJev();
  const due = parsed.dueDate ?? (parsed.startDate ? null : (defaultDueDate ?? null));
  const projectChosen = projectId !== undefined || !!parsed.projectName;
  const triageKey = JSON.stringify([parsed.title.trim(), parsed.startDate, due, projectChosen]);
  const [triage, setTriage] = useState<{ key: string; s: TriageSuggestion } | null>(null);
  const [accepted, setAccepted] = useState<Set<JevKind>>(new Set());
  const [asking, setAsking] = useState(false);
  useEffect(() => {
    const title = parsed.title.trim();
    if (!jev.connected || title.length < 2) {
      setAsking(false);
      return;
    }
    if (triage?.key === triageKey) return;
    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      setAsking(true);
      try {
        const sg = await fetchTriage(
          {
            title,
            startDate: parsed.startDate,
            dueDate: due,
            ...(projectChosen ? { projectId: projectId ?? matched?.id ?? null } : {}),
          },
          ctrl.signal,
        );
        if (!sg || ctrl.signal.aborted) return;
        setTriage({ key: triageKey, s: sg });
        // Auto-apply (opt-in) pre-accepts what Jev is sure about; otherwise the user picks.
        const pre = new Set<JevKind>();
        if (jev.autoApply) {
          if (sg.project?.id && sg.project.confidence >= JEV_CONFIDENT) pre.add('project');
          if (sg.priority.value > 0 && sg.priority.confidence >= JEV_CONFIDENT) pre.add('priority');
          if (sg.fixed.value && sg.fixed.probability >= 0.85) pre.add('fixed');
        }
        setAccepted(pre);
      } catch {
        // Triage is a hint: a failed call just shows nothing.
      } finally {
        if (!ctrl.signal.aborted) setAsking(false);
      }
    }, 450);
    return () => {
      ctrl.abort();
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [triageKey, jev.connected, jev.autoApply]);

  const live = triage?.key === triageKey && parsed.title.trim().length >= 2 ? triage.s : null;
  // A coin-flip project guess is noise: only offer one Jev is at least fairly sure about.
  const jevProject =
    live?.project?.id && !projectChosen && live.project.confidence >= 0.5
      ? activeProjects.find((p) => p.id === live.project!.id && canWriteProject(p.id))
      : undefined;
  const offers: Omit<QuickAddJevOffer, 'on'>[] = [];
  if (live && jevProject) offers.push({ kind: 'project', label: jevProject.name, confidence: live.project!.confidence, projectColor: jevProject.color });
  if (live && parsed.priority === null && live.priority.value > 0)
    offers.push({ kind: 'priority', label: `우선순위 ${PRIORITY_LABEL_KO[live.priority.value]}`, confidence: live.priority.confidence });
  if (live && !parsed.fixed && live.fixed.value) offers.push({ kind: 'fixed', label: '고정 일정', confidence: live.fixed.probability });
  const toggleOffer = (k: JevKind) =>
    setAccepted((cur) => {
      const n = new Set(cur);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const take = (k: JevKind) => accepted.has(k) && offers.some((o) => o.kind === k);

  const submit = async () => {
    const title = parsed.title.trim();
    if (!title || busy) return;
    setBusy(true);
    let pid = projectId ?? null;
    if (matched && !canWriteProject(matched.id)) {
      toast.error(`‘${matched.name}’ 프로젝트는 보기 전용이라 작업을 추가할 수 없어요`);
      return;
    }
    if (parsed.projectName) {
      setBusy(true);
      pid = matched?.id ?? (await createProject({ name: parsed.projectName }))?.id ?? pid;
    }
    if (take('project') && jevProject) pid = jevProject.id;
    const priority = (parsed.priority ?? (take('priority') && live ? live.priority.value : 0)) as Priority;
    const fixed = parsed.fixed || take('fixed');
    const created = await createTask({
      title,
      projectId: pid,
      startDate: parsed.startDate,
      startTime: parsed.startTime,
      dueDate: due,
      dueTime: parsed.dueDate ? parsed.dueTime : null,
      priority,
      fixed: fixed || undefined,
      ...(parsed.estimateMinutes ? { estimateMinutes: parsed.estimateMinutes } : {}),
      ...(defaultAssigneeId ? { assigneeIds: [defaultAssigneeId] } : {}),
    });
    setBusy(false);
    if (created) {
      setValue('');
      setDisabled([]);
      setTriage(null);
      setAccepted(new Set());
      onCreated?.();
    }
  };

  // "목요일" alone is ambiguous: always pair relative words with the actual date.
  const dateText = (d: ISODate) => {
    const rel = formatRelativeKo(d, today);
    return rel.includes('월') ? rel : `${rel} · ${formatShortKo(d).replace(/ \(.\)$/, '')}`;
  };
  const chips = parsed.tokens.map((t): QuickAddChipData => {
    if (t.kind === 'date') {
      const [a, b] = t.value.split('~');
      return { kind: t.kind, label: b ? `${dateText(a!)} → ${dateText(b)}` : dateText(a!), tone: 'info' };
    }
    if (t.kind === 'time') {
      const [a, b] = t.value.split('~');
      const time = b ? formatTimeRangeKo(a!, b) : formatTimeKo(a!);
      // A time typed without a date lands on today or tomorrow: say which.
      const day = !parsed.tokens.some((x) => x.kind === 'date') && parsed.dueDate ? `${formatRelativeKo(parsed.dueDate, today)} ` : '';
      return { kind: t.kind, label: `${day}${time}`, tone: 'info' };
    }
    if (t.kind === 'project')
      return matched
        ? { kind: t.kind, label: matched.name, tone: 'outline', projectColor: matched.color }
        : { kind: t.kind, label: `새 프로젝트 “${t.value}”`, tone: 'outline' };
    if (t.kind === 'priority') {
      const p = Number(t.value) as Priority;
      const tone: BadgeTone = p === 3 ? 'danger' : p === 2 ? 'warn' : 'secondary';
      return { kind: t.kind, label: `우선순위 ${PRIORITY_LABEL_KO[p]}`, tone };
    }
    if (t.kind === 'estimate') return { kind: t.kind, label: `${formatDurationKo(Number(t.value))} 걸림`, tone: 'secondary' };
    return { kind: t.kind, label: '고정 일정', tone: 'outline' };
  });

  // ── Can this date be kept? Asked quietly once the line has a title and a due date.
  const oddsTarget = parsed.title.trim().length >= 2 && due && !parsed.fixed && !(parsed.startTime && parsed.dueTime) ? due : null;
  const oddsKey = oddsTarget ? JSON.stringify([parsed.title.trim(), parsed.estimateMinutes, oddsTarget, projectId ?? matched?.id ?? null]) : '';
  const [oddsHint, setOddsHint] = useState<{ key: string; r: CommitResponse } | null>(null);
  useEffect(() => {
    if (!oddsKey) return;
    if (oddsHint?.key === oddsKey) return;
    let live = true;
    const timer = window.setTimeout(async () => {
      const r = await peekCommit({ title: parsed.title.trim(), estimateMinutes: parsed.estimateMinutes, projectId: projectId ?? matched?.id ?? null, date: oddsTarget! });
      if (live && r) setOddsHint({ key: oddsKey, r });
    }, 650);
    return () => {
      live = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [oddsKey]);
  const oddsNow = oddsHint?.key === oddsKey ? oddsHint.r : null;
  const proposedOdds = oddsNow?.report.proposed ?? null;
  const openCommit = () =>
    setUi({
      commit: { title: parsed.title.trim(), estimateMinutes: parsed.estimateMinutes, projectId: projectId ?? matched?.id ?? null, date: oddsTarget },
      quickAdd: false,
    });
  const showDefaultDate = !parsed.dueDate && !parsed.startDate && defaultDueDate && value.trim();
  const typing = !!value.trim();
  const isModal = variant === 'modal';

  return (
    <QuickAddComposer variant={variant} active={focused || !!value}>
      <QuickAddField
        ref={input}
        value={value}
        onChange={setValue}
        onSubmit={() => void submit()}
        placeholder={placeholder}
        autoFocus={autoFocus}
        busy={busy}
        canSubmit={!!parsed.title.trim()}
        helpOpen={helpOpen}
        onHelpToggle={isModal ? undefined : () => setHelpOpen((o) => !o)}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        onKeyDown={(e) => {
          // Tab takes every Jev suggestion at once (and stays in the field).
          if (e.key === 'Tab' && !e.shiftKey && offers.some((o) => !accepted.has(o.kind))) {
            e.preventDefault();
            setAccepted(new Set(offers.map((o) => o.kind)));
          }
        }}
      />
      {(chips.length > 0 || showDefaultDate || proposedOdds) && (
        <QuickAddChips
          chips={chips}
          onDismiss={(c) => setDisabled((d) => [...d, c.kind])}
          defaultDate={showDefaultDate ? formatRelativeKo(defaultDueDate!, today) : null}
          odds={
            proposedOdds && {
              percent: percentKo(proposedOdds.probability),
              tone: oddsTone(proposedOdds.probability),
              harmed: proposedOdds.harmed.length,
              estimated: oddsNow!.estimated,
            }
          }
          onOddsClick={openCommit}
        />
      )}
      {(offers.length > 0 || (asking && !live && jev.connected)) && typing && (
        <QuickAddJevRow offers={offers.map((o) => ({ ...o, on: accepted.has(o.kind) }))} thinking={asking} onToggle={toggleOffer} />
      )}
      {(isModal || helpOpen) && <QuickAddSyntaxHelp onClose={isModal ? undefined : () => setHelpOpen(false)} />}
    </QuickAddComposer>
  );
});
