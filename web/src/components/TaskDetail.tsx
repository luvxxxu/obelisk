'use client';

import {
  ASSIGNEES_MAX,
  addDays,
  describeActivity,
  diffDays,
  formatRelativeKo,
  formatShortKo,
  formatTimeKo,
  PRIORITY_LABEL_KO,
  STATUS_LABEL_KO,
  viaLabelKo,
  wouldCreateCycle,
  type ActivityEntry,
  type ISODate,
  type ISOTime,
  type ProjectAccessInfo,
  type Priority,
  type Task,
  type TaskStatus,
  type DependencySuggestion,
} from '@obelisk/core';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api } from '@/lib/api';
import { fetchDependencySuggestions, jevMessage, useJev } from '@/lib/jev';
import { useClock } from '@/lib/clock';
import { cx, dateTone, daysLabel, dueSoonLabel, overdueLabel, relativeTime } from '@/lib/format';
import { previewFor, requestDateChange } from '@/lib/reschedule';
import {
  addDependency,
  canEdit,
  canWriteProject,
  createProject,
  memberAvatar,
  memberName,
  removeDependency,
  reschedule,
  selectTask,
  toggleDone,
  updateTask,
  useApp,
} from '@/lib/store';
import { trashTasks } from '@/lib/task-actions';
import { toast } from '@/lib/toast';
import { isApple } from '@/lib/ui-helpers';
import { DatePickerPanel, TimePickerPanel } from './DatePicker';
import { ImpactView } from './ImpactView';
import {
  AutoTextarea,
  Avatar,
  AvatarStack,
  Badge,
  Button,
  Combobox,
  Dot,
  DropdownMenu,
  Icon,
  IconButton,
  isEnter,
  Popover,
  Separator,
  Switch,
  tip,
  Truncate,
  useDisclosure,
  type ComboboxOption,
  type IconName,
} from 'noon-ui';
import { Checkbox, shiftSpan } from './TaskRow';
import { JevMark } from './JevDialogs';
import { EstimateField, OddsBadge, TimeSection } from './TimeTracking';
import { useOdds } from '@/lib/timeplan';
import { setUi } from '@/lib/ui-state';
import js from './Jev.module.css';
import s from './TaskDetail.module.css';

const STATUSES: TaskStatus[] = ['todo', 'doing', 'done', 'canceled'];
const PRIORITIES: Priority[] = [0, 1, 2, 3];
const PRIORITY_COLOR: Record<Priority, string> = {
  0: 'var(--text-3)',
  1: 'var(--info)',
  2: 'var(--warn)',
  3: 'var(--danger)',
};
const FIXED_HINT = '회의·출시일처럼 움직일 수 없는 약속. 앞 작업이 늦어져도 밀리지 않고 ‘충돌’로 알려줘요.';

/* ───────── small presentational helpers (UI only) */

function Chevron() {
  return <Icon name="chevronDown" size={14} className={s.chev} />;
}

function StatusIcon({ status, size = 15 }: { status: TaskStatus; size?: number }) {
  // Inline colours so menu-item icon rules can't flatten them (colour = meaning: doing info, done ok).
  if (status === 'done') return <Icon name="checkCircle" size={size} style={{ color: 'var(--ok)' }} />;
  if (status === 'canceled') return <Icon name="xCircle" size={size} style={{ color: 'var(--text-4)' }} />;
  if (status === 'doing') {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ color: 'var(--info)' }}>
        <circle cx="12" cy="12" r="9" stroke="currentColor" strokeWidth="1.9" />
        <path d="M12 6.5a5.5 5.5 0 0 1 0 11Z" fill="currentColor" />
      </svg>
    );
  }
  return <Icon name="circle" size={size} style={{ color: 'var(--text-3)' }} />;
}

function PriorityIcon({ p, size = 14 }: { p: Priority; size?: number }) {
  if (p === 0) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true" style={{ color: 'var(--text-3)' }}>
        <path d="M5 12h2.5M10.75 12h2.5M16.5 12H19" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
      </svg>
    );
  }
  return <Icon name="flag" size={size} style={{ color: PRIORITY_COLOR[p] }} />;
}

/** relative label ("금요일") gets the plain date next to it ("11/20"); full dates don't. */
function dateMeta(d: ISODate, today: ISODate): string | null {
  const rel = formatRelativeKo(d, today);
  if (rel.includes('월 ')) return null;
  return `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;
}

/* ───────── panel */

export function TaskDetail({ taskId }: { taskId: string }) {
  const app = useApp();
  const task = app.tasks[taskId];
  if (!task) {
    return (
      <div className={s.panel}>
        <div className={s.top}>
          <span className={s.topLabel}>작업 상세</span>
          <div className={s.topActions}>
            <IconButton onClick={() => selectTask(null)} aria-label="닫기" {...tip('닫기', { side: 'bottom', kbd: 'Esc' })}>
              <Icon name="x" />
            </IconButton>
          </div>
        </div>
        <div className={s.missing}>
          <span className={s.missingIcon}>
            <Icon name="search" size={18} />
          </span>
          <div className={s.missingTitle}>작업을 찾을 수 없어요</div>
          <div className={s.missingBody}>휴지통으로 옮겨졌거나 볼 수 없는 작업일 수 있어요.</div>
          <Button asChild variant="outline" size="sm" className={s.missingAction}>
            <Link href="/trash" onClick={() => selectTask(null)}>
              <Icon name="trash" size={15} />
              휴지통에서 찾기
            </Link>
          </Button>
        </div>
      </div>
    );
  }
  return <TaskDetailInner key={task.id} task={task} />;
}

function TaskDetailInner({ task }: { task: Task }) {
  const app = useApp();
  const { today, projects, tasks, deps } = app;
  const readOnly = !canEdit(task, app);
  const org = app.workspace?.kind === 'org';
  const [title, setTitle] = useState(task.title);
  const [notes, setNotes] = useState(task.notes);
  const [moreOpen, setMoreOpen] = useState(false);

  useEffect(() => setTitle(task.title), [task.title]);
  useEffect(() => setNotes(task.notes), [task.notes]);

  const saveTitle = () => {
    const t = title.trim();
    if (!t) return setTitle(task.title);
    if (t !== task.title) void updateTask(task.id, { title: t });
  };
  const saveNotes = () => {
    if (notes !== task.notes) void updateTask(task.id, { notes });
  };

  const project = projects.find((p) => p.id === task.projectId) ?? null;
  const blockers = deps.filter((d) => d.taskId === task.id).map((d) => tasks[d.dependsOnId]).filter(Boolean) as Task[];
  const dependents = deps.filter((d) => d.dependsOnId === task.id).map((d) => tasks[d.taskId]).filter(Boolean) as Task[];
  const active = task.status === 'todo' || task.status === 'doing';

  const setStart = (d: ISODate | null, time?: ISOTime) => {
    let due = task.dueDate;
    if (d && due && d > due) {
      const len = task.startDate ? diffDays(due, task.startDate) : 0;
      due = addDays(d, len);
    }
    requestDateChange(task.id, { startDate: d, dueDate: due, ...(time ? { startTime: time } : {}) });
  };
  const setDue = (d: ISODate | null, time?: ISOTime) => {
    let start = task.startDate;
    if (d && start && start > d) start = d;
    if (!d) start = task.startDate;
    requestDateChange(task.id, { startDate: start, dueDate: d, ...(time ? { dueTime: time } : {}) });
  };
  const setStartTime = (t: ISOTime | null) =>
    requestDateChange(task.id, { startDate: task.startDate, dueDate: task.dueDate, startTime: t });
  const setDueTime = (t: ISOTime | null) =>
    requestDateChange(task.id, { startDate: task.startDate, dueDate: task.dueDate, dueTime: t });

  // A due time makes "overdue" and "due soon" minute-precise, so only then does the panel tick.
  const now = useClock(!!task.dueTime);
  const odds = useOdds(active).byTask.get(task.id);
  const dueOverdue = active && dateTone(task, today, now) === 'overdue' && !!task.dueDate;
  const dueSoon = active && !dueOverdue && now.date === today ? dueSoonLabel(task, now) : null;
  const sameDay = !!task.startDate && task.startDate === task.dueDate;

  return (
    <div className={s.panel}>
      <div className={s.top}>
        <span className={s.ref}>#{task.number}</span>
        {project && (
          <span className={s.crumb}>
            <Dot project={project.color} />
            <Truncate>{project.name}</Truncate>
          </span>
        )}
        <div className={s.topActions}>
          <IconButton
            aria-label="링크 복사"
            {...tip('링크 복사', { side: 'bottom' })}
            onClick={() => {
              void navigator.clipboard?.writeText(`${location.origin}/t/${task.id}`);
              toast.show('작업 링크를 복사했어요');
            }}
          >
            <Icon name="link" size={15} />
          </IconButton>
          {readOnly && (
            <Badge tone="outline" className={s.readOnlyBadge} {...tip('쓰기 권한이 없어 볼 수만 있어요', { side: 'bottom' })}>
              <Icon name="eye" size={12} /> 보기 전용
            </Badge>
          )}
          <DropdownMenu
            label={`“${task.title}” 더 보기`}
            align="end"
            width={232}
            onOpenChange={setMoreOpen}
            entries={() => [
              {
                id: 'cancel',
                label: task.status === 'canceled' ? '취소 해제' : '작업 취소 (보관)',
                icon: <Icon name="archive" size={15} />,
                run: () => void updateTask(task.id, { status: task.status === 'canceled' ? 'todo' : 'canceled' }),
              },
              'sep',
              // No question first: it waits in the trash with its links, and the toast's 실행 취소 (or ⌘Z) brings it back.
              {
                id: 'trash',
                label: '휴지통으로 옮기기',
                hint: isApple() ? '⌫' : 'Del',
                icon: <Icon name="trash" size={15} />,
                danger: true,
                run: () => trashTasks([task.id]),
              },
            ]}
          >
            <IconButton disabled={readOnly} aria-label="더 보기" {...tip(!moreOpen && '더 보기', { side: 'bottom' })}>
              <Icon name="more" size={18} />
            </IconButton>
          </DropdownMenu>
          <Separator orientation="vertical" className={s.topSep} />
          <IconButton onClick={() => selectTask(null)} aria-label="닫기 (Esc)" {...tip('닫기', { side: 'bottom', kbd: 'Esc' })}>
            <Icon name="x" />
          </IconButton>
        </div>
      </div>

      <div className={s.scroll}>
        {/* A disabled fieldset turns every control inside read-only at once; links keep working. */}
        <fieldset className={s.fieldset} disabled={readOnly}>
        <div className={s.titleRow}>
          <span className={s.checkWrap}>
            <Checkbox task={task} onToggle={() => void toggleDone(task.id)} size={22} disabled={readOnly} />
          </span>
          <div className={s.titleField}>
            <AutoTextarea
              className={cx(s.title, task.status === 'done' && s.titleDone)}
              value={title}
              onChange={setTitle}
              onBlur={saveTitle}
              placeholder="작업 제목"
              onKeyDown={(e) => {
                if (isEnter(e)) {
                  e.preventDefault();
                  (e.target as HTMLTextAreaElement).blur();
                }
              }}
            />
          </div>
        </div>

        <div className={s.props}>
          <Prop icon="circleDashed" label="상태">
            <SelectMenu
              label="상태"
              value={task.status}
              options={STATUSES.map((st) => ({ value: st, label: STATUS_LABEL_KO[st], icon: <StatusIcon status={st} /> }))}
              onSelect={(st) => void updateTask(task.id, { status: st })}
            />
          </Prop>

          <Prop icon="flag" label="우선순위">
            <SelectMenu
              label="우선순위"
              value={task.priority}
              options={PRIORITIES.map((p) => ({ value: p, label: PRIORITY_LABEL_KO[p], icon: <PriorityIcon p={p} /> }))}
              onSelect={(p) => void updateTask(task.id, { priority: p })}
            />
          </Prop>

          <Prop icon="calendar" label="시작">
            <DateField
              label="시작일"
              placeholder="시작일 설정"
              value={task.startDate}
              today={today}
              onChange={setStart}
              range={[task.startDate, task.dueDate]}
            />
            {task.startDate && <TimeField label="시작 시각" value={task.startTime} onChange={setStartTime} />}
          </Prop>

          <Prop icon="calendarClock" label="마감">
            <DateField
              label="마감일"
              placeholder="마감일 설정"
              value={task.dueDate}
              today={today}
              onChange={setDue}
              range={[task.startDate, task.dueDate]}
              overdue={dueOverdue}
            />
            {task.dueDate && (
              <TimeField
                label="마감 시각"
                value={task.dueTime}
                onChange={setDueTime}
                min={sameDay ? task.startTime : null}
                overdue={dueOverdue}
              />
            )}
            {dueOverdue && task.dueDate && <Badge tone="danger">{overdueLabel(task.dueDate, today, task.dueTime, now)}</Badge>}
            {dueSoon && <Badge tone="warn">{dueSoon}</Badge>}
            {active && !dueOverdue && <OddsBadge odds={odds} />}
            {active && !readOnly && (
              <button type="button" className={s.inlineLink} onClick={() => setUi({ commit: { taskId: task.id } })}>
                가능한 날짜
              </button>
            )}
          </Prop>

          <Prop icon="timer" label="예상 시간" hint="얼마나 걸릴지 적어 두면 하루 계획과 완료 확률이 정확해져요. 실제 걸린 시간과 비교해 다음 예측을 보정해요.">
            <EstimateField task={task} />
          </Prop>

          <Prop icon="folder" label="프로젝트">
            <ProjectPicker value={task.projectId} onChange={(pid) => void updateTask(task.id, { projectId: pid })} />
          </Prop>

          {org && (
            <Prop icon="user" label="담당자">
              <AssigneePicker task={task} onChange={(ids) => void updateTask(task.id, { assigneeIds: ids })} />
            </Prop>
          )}

          <Prop icon="pin" label="고정 일정" hint={FIXED_HINT}>
            <Switch checked={task.fixed} onChange={(v) => void updateTask(task.id, { fixed: v })} label="고정 일정" />
            <span className={s.switchText}>{task.fixed ? '늦어져도 밀리지 않아요' : '회의·출시일처럼 못 옮기는 일정'}</span>
          </Prop>
        </div>

        <section className={s.section}>
          <div className={s.sectionHead}>
            <h3 className={s.sectionTitle}>
              <Icon name="list" size={14} />
              메모
            </h3>
          </div>
          <div className={s.notesField}>
            <AutoTextarea
              className={s.notes}
              value={notes}
              onChange={setNotes}
              onBlur={saveNotes}
              placeholder="메모, 링크, 체크리스트…"
              minRows={3}
            />
          </div>
        </section>

        <TimeSection task={task} readOnly={readOnly} />

        <DependencySection
          title="먼저 끝나야 하는 작업"
          empty="이 작업을 막고 있는 작업이 없어요"
          list={blockers}
          task={task}
          mode="blockedBy"
        />
        <DependencySection
          title="이 작업을 기다리는 작업"
          empty="이 작업 뒤에 이어지는 작업이 없어요"
          list={dependents}
          task={task}
          mode="blocks"
        />
        {active && !readOnly && <JevLinks task={task} />}

        {active && (task.dueDate || task.startDate) && !readOnly && <DelaySimulator task={task} dependents={dependents} />}
        </fieldset>

        <TaskActivity task={task} />

        <footer className={s.footer}>
          <span className={s.footerItem}>#{task.number}</span>
          <span className={s.footerItem}>
            {new Date(task.createdAt).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })} 생성
            {org && task.createdBy && memberName(task.createdBy, app) ? ` · ${memberName(task.createdBy, app)}` : ''}
          </span>
          {task.postponedCount > 0 && <span className={s.footerItem}>{task.postponedCount}회 미룸</span>}
          {task.completedAt && (
            <span className={s.footerItem}>
              {new Date(task.completedAt).toLocaleDateString('ko-KR', { month: 'long', day: 'numeric' })} 완료
            </span>
          )}
        </footer>
      </div>
    </div>
  );
}

function Prop({ icon, label, hint, children }: { icon: IconName; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className={s.prop}>
      <div className={s.propLabel}>
        <Icon name={icon} size={15} />
        <span className={s.propLabelText}>{label}</span>
        {hint && (
          <span className={s.hint} tabIndex={0} role="img" aria-label={hint} {...tip(hint, { side: 'top' })}>
            <Icon name="info" size={13} />
          </span>
        )}
      </div>
      <div className={s.propValue}>{children}</div>
    </div>
  );
}

/** Ghost "select trigger" + a menu of choices (the current one checked). Selecting calls `onSelect` once. */
function SelectMenu<T extends string | number>({
  label,
  value,
  options,
  onSelect,
}: {
  label: string;
  value: T;
  options: { value: T; label: string; icon: ReactNode }[];
  onSelect: (v: T) => void;
}) {
  const current = options.find((o) => o.value === value);
  return (
    <DropdownMenu
      label={label}
      width={196}
      entries={() =>
        options.map((o) => ({
          id: String(o.value),
          label: o.label,
          icon: o.icon,
          checked: o.value === value,
          run: () => {
            if (o.value !== value) onSelect(o.value);
          },
        }))
      }
    >
      <button type="button" className={s.trigger} aria-label={`${label}: ${current?.label ?? ''}`}>
        {current?.icon}
        <span className={s.triggerText}>{current?.label}</span>
        <Chevron />
      </button>
    </DropdownMenu>
  );
}

function DateField({
  label,
  placeholder,
  value,
  today,
  onChange,
  range,
  overdue,
}: {
  label: string;
  placeholder: string;
  value: ISODate | null;
  today: ISODate;
  onChange: (d: ISODate | null, time?: ISOTime) => void;
  range: [ISODate | null, ISODate | null];
  overdue?: boolean;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const d = useDisclosure();
  const meta = value ? dateMeta(value, today) : null;
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={s.trigger}
        data-empty={!value}
        data-overdue={overdue}
        data-open={d.open}
        aria-haspopup="dialog"
        aria-expanded={d.open}
        aria-label={`${label}: ${value ? formatRelativeKo(value, today) : '없음'}`}
        onClick={d.toggle}
      >
        <span className={s.triggerText}>{value ? formatRelativeKo(value, today) : placeholder}</span>
        {meta && <span className={s.triggerMeta}>{meta}</span>}
        <Chevron />
      </button>
      <Popover anchor={ref} open={d.open} onClose={d.close}>
        <DatePickerPanel
          value={value}
          today={today}
          rangeStart={range[0]}
          rangeEnd={range[1]}
          onPick={(v, time) => {
            d.close();
            onChange(v, time);
          }}
        />
      </Popover>
    </>
  );
}

/** "오후 3:00" next to a date, or a quiet "시간" to add one. */
function TimeField({
  label,
  value,
  onChange,
  min,
  overdue,
}: {
  label: string;
  value: ISOTime | null;
  onChange: (t: ISOTime | null) => void;
  /** Same-day start time: earlier slots are off and the rest show the length. */
  min?: ISOTime | null;
  overdue?: boolean;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const d = useDisclosure();
  return (
    <>
      <button
        ref={ref}
        type="button"
        className={cx(s.trigger, s.timeTrigger)}
        data-empty={!value}
        data-overdue={overdue && !!value}
        data-open={d.open}
        aria-haspopup="dialog"
        aria-expanded={d.open}
        aria-label={`${label}: ${value ? formatTimeKo(value) : '없음'}`}
        onClick={d.toggle}
      >
        {!value && <Icon name="clock" size={14} className={s.triggerIcon} />}
        <span className={s.triggerText}>{value ? formatTimeKo(value) : '시간'}</span>
        <Chevron />
      </button>
      <Popover anchor={ref} open={d.open} onClose={d.close}>
        <TimePickerPanel
          value={value}
          min={min}
          onPick={(t) => {
            d.close();
            onChange(t);
          }}
        />
      </Popover>
    </>
  );
}

/** Combobox value for "no project" (options are strings; projects have UUIDs). */
const INBOX = 'inbox';

function ProjectPicker({ value, onChange }: { value: string | null; onChange: (id: string | null) => void }) {
  const { projects, workspace } = useApp();
  const pathname = usePathname();
  const current = projects.find((p) => p.id === value);
  // Tasks can only move into projects you may write to.
  const options: ComboboxOption[] = [
    { value: INBOX, label: '인박스', icon: <Icon name="inbox" size={15} /> },
    ...projects
      .filter((p) => !p.archivedAt && canWriteProject(p.id))
      .map((p) => ({ value: p.id, label: p.name, icon: <Dot project={p.color} /> })),
  ];
  const canCreate = workspace?.canCreateProjects ?? true;
  const href = current ? `/projects/${current.id}` : null;

  return (
    <>
      <Combobox
        label="프로젝트"
        options={options}
        value={value ?? INBOX}
        onChange={(v) => onChange(v === INBOX ? null : v)}
        searchPlaceholder={canCreate ? '프로젝트 검색 또는 새로 만들기' : '프로젝트 검색'}
        emptyText="맞는 프로젝트가 없어요"
        onCreate={
          canCreate
            ? async (name) => {
                const p = await createProject({ name });
                if (p) onChange(p.id);
              }
            : undefined
        }
        createLabel={(q) => `새 프로젝트 “${q}”`}
        width={260}
      >
        <button type="button" className={s.trigger} aria-label={`프로젝트: ${current?.name ?? '인박스'}`}>
          {current ? (
            <>
              <Dot project={current.color} />
              <span className={s.triggerText}>{current.name}</span>
            </>
          ) : (
            <>
              <Icon name="inbox" size={14} className={s.triggerIcon} />
              <span className={s.triggerText}>인박스</span>
            </>
          )}
          <Chevron />
        </button>
      </Combobox>
      {href && pathname !== href && (
        <IconButton asChild aria-label="프로젝트 열기" {...tip('프로젝트 열기', { side: 'top' })}>
          <Link href={href}>
            <Icon name="arrowUpRight" size={14} />
          </Link>
        </IconButton>
      )}
    </>
  );
}

function DependencySection({
  title,
  empty,
  list,
  task,
  mode,
}: {
  title: string;
  empty: string;
  list: Task[];
  task: Task;
  mode: 'blockedBy' | 'blocks';
}) {
  const { tasks, deps, today, projects } = useApp();

  // Open tasks that can be linked without a cycle, this project's first, newest first.
  const options = useMemo<ComboboxOption[]>(() => {
    const existing = new Set(list.map((t) => t.id));
    return Object.values(tasks)
      .filter((t) => t.id !== task.id && !existing.has(t.id) && (t.status === 'todo' || t.status === 'doing'))
      .filter((t) =>
        mode === 'blockedBy' ? !wouldCreateCycle(deps, task.id, t.id) : !wouldCreateCycle(deps, t.id, task.id),
      )
      .sort((a, b) => (a.projectId === task.projectId ? 0 : 1) - (b.projectId === task.projectId ? 0 : 1) || b.number - a.number)
      .map((t) => ({
        value: t.id,
        label: t.title,
        icon: <span className={s.depNum}>#{t.number}</span>,
        hint: t.dueDate ? formatRelativeKo(t.dueDate, today) : undefined,
        keywords: `#${t.number}`,
      }));
  }, [tasks, deps, task, list, mode, today]);

  const add = async (otherId: string) => {
    if (mode === 'blockedBy') await addDependency(task.id, otherId);
    else await addDependency(otherId, task.id);
  };

  return (
    <section className={s.section}>
      <div className={s.sectionHead}>
        <h3 className={s.sectionTitle}>
          <Icon name={mode === 'blockedBy' ? 'lock' : 'link'} size={14} />
          {title}
          {list.length > 0 && <span className={s.count}>{list.length}</span>}
        </h3>
        <Combobox
          label={`${title} 추가`}
          options={options}
          value={null}
          onChange={(id) => void add(id)}
          searchPlaceholder="작업 검색 (제목 또는 #번호)"
          emptyText="연결할 수 있는 작업이 없어요"
          align="end"
          width={320}
        >
          <Button variant="ghost" size="xs" className={s.addBtn}>
            <Icon name="plus" size={14} /> 추가
          </Button>
        </Combobox>
      </div>
      {list.length === 0 ? (
        <div className={s.depEmpty}>{empty}</div>
      ) : (
        <ul className={s.depList}>
          {list.map((t) => {
            const done = t.status === 'done' || t.status === 'canceled';
            const p = projects.find((x) => x.id === t.projectId);
            return (
              <li key={t.id} className={cx(s.dep, done && s.depDone)}>
                <StatusIcon status={t.status} size={15} />
                <button className={s.depTitle} onClick={() => selectTask(t.id)}>
                  <span className={s.depNum}>#{t.number}</span>
                  {t.title}
                </button>
                {p && p.id !== task.projectId && (
                  <Dot project={p.color} {...tip(p.name, { side: 'top' })} />
                )}
                <span className={s.depDate}>{t.dueDate ? formatShortKo(t.dueDate) : ''}</span>
                <button
                  className={s.depRemove}
                  aria-label="연결 해제"
                  {...tip('연결 해제', { side: 'top' })}
                  onClick={() =>
                    void (mode === 'blockedBy' ? removeDependency(task.id, t.id) : removeDependency(t.id, task.id))
                  }
                >
                  <Icon name="x" size={14} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

/* ───────── Jev: likely "must finish first" / "waits for this" links */

type JevLinkState =
  | { status: 'idle' | 'loading' }
  | { status: 'error'; error: string }
  | { status: 'ready'; blockedBy: DependencySuggestion[]; blocks: DependencySuggestion[] };

function JevLinks({ task }: { task: Task }) {
  const jev = useJev();
  const { tasks, deps } = useApp();
  const [st, setSt] = useState<JevLinkState>({ status: 'idle' });
  useEffect(() => setSt({ status: 'idle' }), [task.id]);
  if (!jev.connected) return null;

  const run = async () => {
    setSt({ status: 'loading' });
    try {
      const r = await fetchDependencySuggestions(task.id);
      setSt({ status: 'ready', blockedBy: r.blockedBy, blocks: r.blocks });
    } catch (e) {
      setSt({ status: 'error', error: jevMessage(e) });
    }
  };

  const linked = (sg: DependencySuggestion) =>
    sg.direction === 'blockedBy'
      ? deps.some((d) => d.taskId === task.id && d.dependsOnId === sg.taskId)
      : deps.some((d) => d.taskId === sg.taskId && d.dependsOnId === task.id);
  const rows = st.status === 'ready' ? [...st.blockedBy, ...st.blocks].filter((sg) => tasks[sg.taskId] && !linked(sg)) : [];

  return (
    <section className={cx(s.section, js.links)} aria-label="Jev 연결 제안">
      <div className={js.linksHead}>
        <JevMark size="sm" />
        <span className={js.linksTitle}>Jev 연결 제안</span>
        {st.status !== 'loading' && (
          <Button variant="ghost" size="xs" onClick={() => void run()}>
            {st.status === 'idle' ? '선후 관계 찾기' : '다시 찾기'}
          </Button>
        )}
      </div>
      {st.status === 'idle' && <p className={js.linksNote}>같은 프로젝트에서 먼저 끝나야 할 일과 이 작업을 기다릴 일을 찾아 연결을 제안해요.</p>}
      {st.status === 'loading' && (
        <p className={js.linksNote}>
          <span className={js.pulse} aria-hidden="true" /> Jev가 살펴보는 중…
        </p>
      )}
      {st.status === 'error' && <p className={js.linksError}>{st.error}</p>}
      {st.status === 'ready' && rows.length === 0 && (
        <p className={js.linksNote}>
          {st.blockedBy.length + st.blocks.length > 0 ? '제안한 연결을 모두 반영했어요.' : '순서가 분명한 작업을 찾지 못했어요.'}
        </p>
      )}
      {rows.length > 0 && (
        <ul className={js.linkList}>
          {rows.map((sg) => {
            const other = tasks[sg.taskId]!;
            return (
              <li key={`${sg.direction}-${sg.taskId}`} className={js.linkRow}>
                <span className={js.linkDir} data-dir={sg.direction}>
                  <Icon name={sg.direction === 'blockedBy' ? 'lock' : 'link'} size={12} />
                  {sg.direction === 'blockedBy' ? '먼저' : '다음'}
                </span>
                <button type="button" className={js.linkTitle} onClick={() => selectTask(other.id)}>
                  <span className={js.num}>#{other.number}</span>
                  <span className={js.title}>{other.title}</span>
                </button>
                <span className={js.linkP}>{Math.round(sg.probability * 100)}%</span>
                <Button
                  variant="outline"
                  size="xs"
                  onClick={() => void (sg.direction === 'blockedBy' ? addDependency(task.id, other.id) : addDependency(other.id, task.id))}
                  {...tip(sg.direction === 'blockedBy' ? `#${other.number}이 끝나야 이 작업을 시작해요` : `이 작업이 끝나야 #${other.number}을 시작해요`, { side: 'top' })}
                >
                  연결
                </Button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

function DelaySimulator({ task, dependents }: { task: Task; dependents: Task[] }) {
  const { today } = useApp();
  const [days, setDays] = useState<number | null>(null);
  const pickRef = useRef<HTMLButtonElement>(null);
  const pick = useDisclosure();
  const anchor = (task.dueDate ?? task.startDate)!;

  const activeDependents = dependents.filter((t) => t.status === 'todo' || t.status === 'doing');
  const slack = useMemo(() => {
    let min: number | null = null;
    for (const t of activeDependents) {
      const st = t.startDate ?? t.dueDate;
      if (!st) continue;
      const v = Math.max(0, diffDays(st, anchor));
      min = min === null ? v : Math.min(min, v);
    }
    return min;
  }, [activeDependents, anchor]);

  const preview = useMemo(() => (days ? previewFor(task.id, shiftSpan(task, days)) : null), [days, task]);
  const oneDay = useMemo(() => previewFor(task.id, shiftSpan(task, 1)), [task]);
  const custom = !!days && ![1, 3, 7].includes(days);

  return (
    <section className={s.sim} aria-label="지연 영향 미리보기">
      <div className={s.simHead}>
        <span className={s.simIcon}>
          <Icon name="ripple" size={16} />
        </span>
        <div className={s.simText}>
          <h3 className={s.simTitle}>이 작업이 늦어지면?</h3>
          <p className={s.simSub}>
            {activeDependents.length === 0
              ? '뒤에 이어지는 작업이 없어서 미뤄도 다른 일정에는 영향이 없어요.'
              : slack === null
                ? `후속 작업 ${activeDependents.length}개가 기다리고 있어요.`
                : slack === 0
                  ? `여유 없음 · 하루만 늦어도 ${oneDay.report.summary.delayedCount}개 작업이 밀려요${oneDay.report.summary.conflictCount ? ` (고정 일정 충돌 ${oneDay.report.summary.conflictCount})` : ''}.`
                  : `여유 ${slack}일 · ${formatRelativeKo(addDays(anchor, slack), today)}까지는 미뤄도 다른 일정이 그대로예요.`}
          </p>
        </div>
      </div>
      <div className={s.simButtons} role="group" aria-label="얼마나 늦어질지 골라 보세요">
        {[1, 3, 7].map((n) => (
          <button key={n} className={s.simBtn} aria-pressed={days === n} onClick={() => setDays(days === n ? null : n)}>
            +{daysLabel(n)}
          </button>
        ))}
        <button ref={pickRef} className={s.simBtn} aria-pressed={custom} onClick={pick.toggle}>
          <Icon name="calendar" size={13} />
          {custom ? `+${daysLabel(days!)}` : '날짜…'}
        </button>
        <Popover anchor={pickRef} open={pick.open} onClose={pick.close}>
          <DatePickerPanel
            value={null}
            today={today}
            clearable={false}
            min={addDays(anchor, 1)}
            onPick={(d) => {
              pick.close();
              if (d) setDays(diffDays(d, anchor));
            }}
          />
        </Popover>
      </div>
      {preview && days && (
        <div className={s.simResult}>
          <ImpactView report={preview.report} />
          <div className={s.simActions}>
            <Button variant="ghost" size="sm" onClick={() => setDays(null)}>
              닫기
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={async () => {
                if (await reschedule(preview.only, task.id)) setDays(null);
              }}
            >
              이 작업만 미루기
            </Button>
            {preview.cascade.length > 1 && (
              <Button
                variant="primary"
                size="sm"
                onClick={async () => {
                  if (await reschedule(preview.cascade, task.id)) {
                    toast.show(`${preview.cascade.length}개 작업 일정을 함께 옮겼어요`);
                    setDays(null);
                  }
                }}
              >
                연쇄 적용 · {preview.cascade.length}개
              </Button>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

/* ───────── assignee (organizations) */

function AssigneePicker({ task, onChange }: { task: Task; onChange: (ids: string[]) => void }) {
  const app = useApp();
  // Bumped each time the list opens, so who can see the project is read fresh then (not on every task).
  const [opened, setOpened] = useState(0);
  const [access, setAccess] = useState<ProjectAccessInfo | null>(null);

  // Who can see this task's project — someone who can't can't be its assignee.
  useEffect(() => {
    if (!opened || !task.projectId) return;
    let alive = true;
    api<{ access: ProjectAccessInfo }>('GET', `/api/projects/${task.projectId}/access`)
      .then((r) => alive && setAccess(r.access))
      .catch(() => alive && setAccess(null));
    return () => {
      alive = false;
    };
  }, [opened, task.projectId]);

  const ids = task.assigneeIds;
  const people = ids.map((id) => {
    const m = app.members.find((x) => x.id === id);
    return { id, name: m?.name ?? '전 멤버', src: m?.avatarUrl ?? null };
  });
  const full = ids.length >= ASSIGNEES_MAX;
  const canSee = (id: string) => !task.projectId || !access || access.effective.some((e) => e.userId === id && e.level);
  // Taking someone off is always allowed; adding needs room and their access to the project.
  const options: ComboboxOption[] = app.members
    .slice()
    .sort((a, b) => Number(b.id === app.user?.id) - Number(a.id === app.user?.id))
    .map((m) => {
      const on = ids.includes(m.id);
      const hint = on ? undefined : !canSee(m.id) ? '프로젝트 권한 없음' : full ? `${ASSIGNEES_MAX}명까지` : undefined;
      return {
        value: m.id,
        label: m.id === app.user?.id ? `${m.name} (나)` : m.name,
        icon: <Avatar name={m.name} src={m.avatarUrl} size="xs" />,
        hint,
        keywords: m.email,
        disabled: !!hint,
      };
    });
  const label = people.length === 0 ? '없음' : people.map((p) => p.name).join(', ');
  const open = (e: { key?: string; type: string }) => {
    if (e.type === 'click' || e.key === 'ArrowDown' || e.key === 'ArrowUp') setOpened((n) => n + 1);
  };

  return (
    <Combobox
      label="담당자"
      multiple
      options={options}
      value={ids}
      onChange={onChange}
      searchPlaceholder="이름이나 이메일로 찾기"
      emptyText="일치하는 멤버가 없어요"
      width={280}
    >
      <button
        type="button"
        className={s.trigger}
        data-empty={!ids.length}
        aria-label={`담당자: ${label}`}
        onClick={open}
        onKeyDown={open}
        {...tip(people.length > 1 && label, { side: 'bottom' })}
      >
        {people.length === 1 ? (
          <>
            <Avatar name={people[0]!.name} src={people[0]!.src} size="sm" className={s.assigneeAvatar} />
            <span className={s.triggerText}>{people[0]!.name}</span>
          </>
        ) : people.length > 1 ? (
          <>
            <AvatarStack people={people} size="xs" max={4} />
            <span className={s.triggerText}>
              {people.length === 2 ? label : `${people[0]!.name} 외 ${people.length - 1}명`}
            </span>
          </>
        ) : (
          <span className={s.triggerText}>담당자 지정</span>
        )}
        <Chevron />
      </button>
    </Combobox>
  );
}

/* ───────── activity (who changed what) */

function TaskActivity({ task }: { task: Task }) {
  const app = useApp();
  const [entries, setEntries] = useState<ActivityEntry[] | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let alive = true;
    api<{ activity: ActivityEntry[] }>('GET', `/api/tasks/${task.id}/activity`)
      .then((r) => alive && setEntries(r.activity))
      .catch(() => alive && setEntries([]));
    return () => {
      alive = false;
    };
  }, [task.id, task.updatedAt]);

  if (!entries?.length) return null;
  const shown = all ? entries : entries.slice(0, 6);
  return (
    <section className={s.section} aria-label="활동 기록">
      <div className={s.sectionHead}>
        <h3 className={s.sectionTitle}>
          <Icon name="activity" size={14} />
          활동
        </h3>
      </div>
      <ol className={s.activity}>
        {shown.map((e) => {
          const via = viaLabelKo(e.via, e.client);
          return (
            <li key={e.id} className={s.activityItem}>
              <Avatar name={e.actor.name} src={memberAvatar(e.actor.id, app)} size="sm" className={s.activityAvatar} />
              <div className={s.activityBody}>
                <span className={s.activityText}>
                  <strong>{e.actor.name}</strong> {describeActivity(e)}
                </span>
                <span className={s.activityMeta}>
                  <time dateTime={e.createdAt} title={new Date(e.createdAt).toLocaleString('ko-KR')}>
                    {relativeTime(e.createdAt)}
                  </time>
                  {via && (
                    <>
                      {' · '}
                      <span className={s.activityVia}>
                        <Icon name={e.via === 'oauth' ? 'plug' : e.via === 'webhook' ? 'link' : 'key'} size={11} />
                        {via}
                      </span>
                    </>
                  )}
                </span>
              </div>
            </li>
          );
        })}
      </ol>
      {entries.length > 6 && (
        <button className={s.activityMore} onClick={() => setAll((v) => !v)}>
          {all ? '접기' : `이전 기록 ${entries.length - 6}개 더 보기`}
        </button>
      )}
    </section>
  );
}
