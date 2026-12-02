'use client';

import {
  addDays,
  DEFAULT_FIT_CONFIDENCE,
  FIT_CONFIDENCES,
  FIT_OPTION_LABEL_KO,
  fitDialChanges,
  fitDialDropped,
  formatRelativeKo,
  percentKo,
  type FitChange,
  type FitHarm,
  type FitOption,
  type ISODate,
  type Project,
  type Task,
} from '@obelisk/core';
import { Button, Dial, Icon, IconButton, Popover, Segment, SegmentedControl, tip, useDisclosure } from 'noon-ui';
import { useEffect, useMemo, useRef, useState } from 'react';
import { applyFit, useFit } from '@/lib/fit';
import { memberName, useApp } from '@/lib/store';
import { DatePickerPanel } from './DatePicker';
import s from './ScopeDial.module.css';

export interface ScopePreview {
  /** Tasks the dial (or the option under the pointer) would move past the target. */
  dimmed: ReadonlySet<string>;
  target: ISODate;
}

/** Work in hours, never days: "약 27시간" reads as effort, "1일" would read as a calendar day. */
const workKo = (minutes: number) => (minutes < 60 ? `${Math.max(1, Math.round(minutes))}분` : `${Math.round(minutes / 60)}시간`);

const md = (d: ISODate | null) => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '날짜 없음');

/** The latest date the project's open work is planned for, if it is still ahead; else a week out. */
function defaultTarget(active: Task[], today: ISODate): ISODate {
  const latest = active.map((t) => t.dueDate ?? t.startDate).filter((d): d is ISODate => !!d).sort().at(-1);
  return latest && latest >= today ? latest : addDays(today, 7);
}

/** Tasks the changes move past the target (drops and defers; a new assignee moves nothing). */
function movedBy(changes: readonly FitChange[]): Set<string> {
  return new Set(changes.filter((c) => c.kind !== 'assign').map((c) => c.taskId));
}

/**
 * 날짜에 맞추기: turn the dial to drop the least important work one piece at a time and watch the
 * odds of finishing by the target change; or take one of the alternatives (drop, defer other work,
 * hand work over, move the date). The timeline under it fades what would move.
 */
export function ScopeDial({
  project,
  active,
  readOnly,
  onPreview,
  onClose,
}: {
  project: Project;
  active: Task[];
  readOnly: boolean;
  onPreview: (p: ScopePreview | null) => void;
  onClose: () => void;
}) {
  const app = useApp();
  const today = app.today;
  const [date, setDate] = useState<ISODate>(() => defaultTarget(active, today));
  const [confidence, setConfidence] = useState<number>(DEFAULT_FIT_CONFIDENCE);
  const [pos, setPos] = useState(0);
  const [hover, setHover] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const picker = useDisclosure();
  const dateRef = useRef<HTMLButtonElement>(null);
  const fit = useFit(project.id, date, confidence);
  const report = fit.report;

  // A new question starts the dial over: its clicks mean different work now.
  useEffect(() => {
    setPos(0);
    setHover(null);
  }, [date, confidence]);

  const max = report ? report.ladder.length - 1 : 0;
  const k = Math.min(pos, max);
  const step = report?.ladder[k] ?? null;
  const hovered = report?.options.find((o) => o.id === hover) ?? null;

  const dimmed = useMemo<ReadonlySet<string>>(() => {
    if (!report) return new Set();
    if (hovered) return movedBy(hovered.changes);
    return fitDialDropped(report, k);
  }, [report, hovered, k]);

  useEffect(() => onPreview({ dimmed, target: date }), [dimmed, date]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => onPreview(null), []); // eslint-disable-line react-hooks/exhaustive-deps

  const name = (id: string) => {
    const t = app.tasks[id];
    return t ? `#${t.number} ${t.title}` : '볼 수 없는 작업';
  };
  const names = (ids: readonly string[]) => (ids.length ? ids.map((id) => memberName(id, app) ?? '알 수 없음').join(', ') : '담당자 없음');
  const listOf = (ids: readonly string[], cap = 4) =>
    ids.length > cap ? `${ids.slice(0, cap).map(name).join(', ')} 외 ${ids.length - cap}개` : ids.map(name).join(', ');

  // While the next answer is computed, the changes on screen answer the previous question.
  const locked = busy || fit.loading;
  const apply = async (changes: FitChange[]) => {
    if (locked || !changes.length) return;
    setBusy(true);
    const ok = await applyFit(project.id, { date, confidence, changes });
    setBusy(false);
    if (ok) {
      setPos(0);
      setHover(null);
    }
  };

  const conf = percentKo(confidence);
  const droppedNow = report ? report.ladder.slice(1, k + 1).flatMap((st) => st.taskIds) : [];

  return (
    <section className={s.panel} aria-label="날짜에 맞추기">
      <header className={s.head}>
        <span className={s.title}>
          <Icon name="target" size={15} />
          날짜에 맞추기
        </span>
        <div className={s.controls}>
          <span className={s.controlLabel}>목표일</span>
          <Button ref={dateRef} variant="outline" size="sm" onClick={picker.toggle} aria-haspopup="dialog" aria-expanded={picker.open}>
            <Icon name="calendar" size={14} />
            {formatRelativeKo(date, today)}
          </Button>
          <Popover anchor={dateRef} open={picker.open} onClose={picker.close} width={280}>
            <DatePickerPanel
              value={date}
              today={today}
              min={today}
              clearable={false}
              onPick={(d) => {
                if (d && d >= today) setDate(d);
                picker.close();
              }}
            />
          </Popover>
          <span className={s.controlLabel}>확률</span>
          <SegmentedControl size="sm" role="group" aria-label="확률">
            {FIT_CONFIDENCES.map((c) => (
              <Segment key={c} aria-pressed={confidence === c} onClick={() => setConfidence(c)}>
                {percentKo(c)}
              </Segment>
            ))}
          </SegmentedControl>
        </div>
        <IconButton className={s.close} onClick={onClose} aria-label="닫기" {...tip('닫기', { side: 'bottom' })}>
          <Icon name="x" size={16} />
        </IconButton>
      </header>

      {!report ? (
        <div className={s.placeholder}>{fit.error ?? '계산하는 중'}</div>
      ) : (
        <div className={s.body} data-loading={fit.loading || undefined}>
          <div className={s.dialCol}>
            <Dial
              value={k}
              max={max}
              onChange={(v) => {
                setHover(null);
                setPos(v);
              }}
              ticks={report.ladder.map((st) => (st.probability >= confidence ? 'on' : 'off'))}
              mark={report.enough && report.enough > 0 ? report.enough : null}
              label="뺄 작업 수"
              valueText={(v) => `${v === 0 ? '그대로' : `${v}단계`} · ${percentKo(report.ladder[v]?.probability ?? 0)}`}
            >
              <span className={s.readout}>
                <span className={s.readoutPct} data-on={(step?.probability ?? 0) >= confidence || undefined}>
                  {percentKo(step?.probability ?? report.probability)}
                </span>
                <span className={s.readoutCap}>{md(report.target)}까지</span>
              </span>
            </Dial>
          </div>

          <div className={s.main}>
            <div className={s.summary} aria-live="polite">
              {k === 0 ? (
                report.fits ? (
                  <p className={s.lead}>그대로도 {percentKo(report.probability)}로 충분해요</p>
                ) : (
                  <>
                    <p className={s.lead}>
                      그대로면 <strong>{percentKo(report.probability)}</strong>
                    </p>
                    <p className={s.sub}>
                      {conf} 확률로 끝나는 날 {report.earliest ? formatRelativeKo(report.earliest, today) : '6개월 뒤 이후'}
                    </p>
                    {max === 0 && <p className={s.sub}>뺄 수 있는 작업이 없어요. 우선순위가 높음이 아닌 작업만 뺄 수 있어요.</p>}
                    {max > 0 && <p className={s.hint}>다이얼을 돌리면 덜 중요한 작업부터 하나씩 목표일 뒤로 빠져요.</p>}
                  </>
                )
              ) : (
                <>
                  <p className={s.lead}>
                    작업 {droppedNow.length}개를 목표일 뒤로 · <strong>{percentKo(step!.probability)}</strong>
                    {step!.probability < confidence && <span className={s.short}>기준 미달</span>}
                  </p>
                  <p className={s.sub}>{listOf(droppedNow, 6)}</p>
                  {!readOnly && (
                    <div className={s.applyRow}>
                      <Button size="sm" onClick={() => void apply(fitDialChanges(report, k))} disabled={locked}>
                        이대로 적용
                      </Button>
                      <span className={s.hint}>마감일이 {md(report.target)} 다음 근무일로 옮겨져요. 언제든 실행 취소할 수 있어요.</span>
                    </div>
                  )}
                </>
              )}
            </div>

            {report.options.length > 0 && (
              <div className={s.options}>
                <span className={s.optionsTitle}>대안</span>
                <ul className={s.optionList}>
                  {report.options.map((o) => (
                    <OptionRow
                      key={o.id}
                      option={o}
                      today={today}
                      active={hover === o.id}
                      readOnly={readOnly}
                      busy={locked}
                      name={name}
                      names={names}
                      listOf={listOf}
                      onHover={(on) => setHover((h) => (on ? o.id : h === o.id ? null : h))}
                      onApply={() => (o.kind === 'date' ? o.date && setDate(o.date) : void apply(o.changes))}
                    />
                  ))}
                </ul>
              </div>
            )}

            <p className={s.foot}>
              남은 작업 {report.scope.open}개
              {report.scope.remainingMinutes > 0 && ` (약 ${workKo(report.scope.remainingMinutes)})`}
              {report.scope.later > 0 && ` · 목표일 뒤로 잡힌 작업 ${report.scope.later}개는 제외`}
              {readOnly && ' · 보기 전용이라 적용할 수 없어요'}
            </p>
            {fit.error && <p className={s.error}>{fit.error}</p>}
          </div>
        </div>
      )}
    </section>
  );
}

function OptionRow({
  option: o,
  today,
  active,
  readOnly,
  busy,
  name,
  names,
  listOf,
  onHover,
  onApply,
}: {
  option: FitOption;
  today: ISODate;
  active: boolean;
  readOnly: boolean;
  busy: boolean;
  name: (id: string) => string;
  names: (ids: readonly string[]) => string;
  listOf: (ids: readonly string[], cap?: number) => string;
  onHover: (on: boolean) => void;
  onApply: () => void;
}) {
  const lines: string[] =
    o.kind === 'drop'
      ? [listOf(o.changes.map((c) => c.taskId))]
      : o.kind === 'date'
        ? [o.date ? formatRelativeKo(o.date, today) : '']
        : o.changes.map((c) =>
            c.kind === 'assign' ? `${name(c.taskId)} · ${names(c.from)} → ${names(c.to)}` : `${name(c.taskId)} · ${md(c.from)} → ${md(c.to)}`,
          );
  const harm = (h: FitHarm) =>
    `영향: ${name(h.taskId)} · ${h.kind === 'late' ? '제때 끝낼 확률' : '고정 일정과 겹칠 확률'} ${percentKo(h.before)} → ${percentKo(h.after)}`;
  return (
    <li
      className={s.option}
      data-active={active || undefined}
      onPointerEnter={() => onHover(true)}
      onPointerLeave={() => onHover(false)}
      onFocus={() => onHover(true)}
      onBlur={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && onHover(false)}
    >
      <div className={s.optionBody}>
        <span className={s.optionHead}>
          <span className={s.optionLabel}>{FIT_OPTION_LABEL_KO[o.kind]}</span>
          <span className={s.optionPct} data-on={o.reaches || undefined}>
            {percentKo(o.probability)}
          </span>
          {!o.reaches && <span className={s.short}>기준 미달</span>}
        </span>
        {lines.map((l, i) => (
          <span key={i} className={s.optionLine}>
            {l}
          </span>
        ))}
        {o.harmed.slice(0, 3).map((h) => (
          <span key={`${h.taskId}:${h.kind}`} className={s.optionHarm}>
            {harm(h)}
          </span>
        ))}
      </div>
      {(o.kind === 'date' || !readOnly) && (
        <Button className={s.optionBtn} variant="outline" size="xs" onClick={onApply} disabled={busy && o.kind !== 'date'}>
          {o.kind === 'date' ? '이 날짜로 보기' : '적용'}
        </Button>
      )}
    </li>
  );
}
