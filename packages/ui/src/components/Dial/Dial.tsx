import { useEffect, useRef, type CSSProperties, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from 'react';
import { cx } from '../../lib/cx';
import s from './Dial.module.css';

export interface DialProps {
  /** Current position, 0…max. */
  value: number;
  /** Last position. 0 = nothing to turn to (the dial shows one tick and stays put). */
  max: number;
  onChange: (value: number) => void;
  /**
   * One per position (max + 1): 'on' ticks in ink, 'off' in faint grey. Use it for what each click
   * reaches, e.g. positions at or above a target probability.
   */
  ticks?: readonly ('on' | 'off')[];
  /** A position to stress with a longer tick (the first that reaches the target). */
  mark?: number | null;
  /** Diameter in px (default 148). */
  size?: number;
  /** What it turns, for screen readers ("뺄 작업 수"). */
  label: string;
  /** Spoken value: "3단계 · 86%". */
  valueText?: (value: number) => string;
  disabled?: boolean;
  /** Centred over the knob: the readout. */
  children?: ReactNode;
  className?: string;
  style?: CSSProperties;
}

/** The arc runs from 7:30 to 4:30, clockwise. */
const SWEEP = 270;
const START = -135;

/** Degrees clockwise from 12 o'clock → point on a circle of radius r around (c, c). */
const polar = (c: number, r: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  return { x: c + r * Math.sin(a), y: c - r * Math.cos(a) };
};

/**
 * A rotary knob with detents (role="slider"). Drag around it, click a tick, use the arrow keys, or
 * scroll while it has focus. Every position is a detent: the knob never rests between two. The
 * value arc and the indicator follow at --dur; nothing springs.
 */
export function Dial({ value, max, onChange, ticks, mark = null, size = 148, label, valueText, disabled, children, className, style }: DialProps) {
  const ref = useRef<HTMLDivElement>(null);
  const last = useRef(value);
  const wheel = useRef(0);
  last.current = value;
  const steps = Math.max(0, Math.floor(max));
  const v = Math.max(0, Math.min(steps, Math.round(value)));
  const angleOf = (k: number) => (steps ? START + (SWEEP * k) / steps : START);
  const set = (k: number) => {
    const next = Math.max(0, Math.min(steps, k));
    if (next !== last.current && !disabled) onChange(next);
  };

  // Wheel only while focused, so passing over it never hijacks the page scroll.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (document.activeElement !== el || disabled || !steps) return;
      e.preventDefault();
      wheel.current += e.deltaY;
      if (Math.abs(wheel.current) < 40) return;
      const dir = wheel.current > 0 ? 1 : -1;
      wheel.current = 0;
      const next = Math.max(0, Math.min(steps, last.current + dir));
      if (next !== last.current) onChange(next);
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [steps, disabled, onChange]);

  const fromPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    let deg = (Math.atan2(dx, -dy) * 180) / Math.PI; // clockwise from 12 o'clock
    // The gap at the bottom belongs to whichever end the knob is nearer.
    if (deg > -START || deg < START) deg = last.current > steps / 2 ? -START : START;
    return Math.round(((deg - START) / SWEEP) * steps);
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (disabled || !steps || e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    e.currentTarget.focus();
    set(fromPointer(e));
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
    set(fromPointer(e));
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (disabled || !steps) return;
    const page = Math.max(1, Math.round(steps / 4));
    const map: Record<string, number> = {
      ArrowRight: v + 1,
      ArrowUp: v + 1,
      ArrowLeft: v - 1,
      ArrowDown: v - 1,
      PageUp: v + page,
      PageDown: v - page,
      Home: 0,
      End: steps,
    };
    if (!(e.key in map)) return;
    e.preventDefault();
    set(map[e.key]!);
  };

  const c = size / 2;
  const track = c - 14;
  const tickOuter = c - 2;
  const tickInner = c - 8;
  const knob = track - 9;
  const circumference = 2 * Math.PI * track;
  const arcLen = (SWEEP / 360) * circumference;
  const valueLen = steps ? (arcLen * v) / steps : 0;

  return (
    <div
      ref={ref}
      className={cx(s.dial, disabled && s.disabled, className)}
      style={{ width: size, height: size, ...style }}
      role="slider"
      tabIndex={disabled ? -1 : 0}
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={steps}
      aria-valuenow={v}
      aria-valuetext={valueText?.(v)}
      aria-disabled={disabled || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onKeyDown={onKeyDown}
    >
      <svg className={s.svg} width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        {/* the track and how far it is turned; both start at 7:30 */}
        <circle className={s.track} cx={c} cy={c} r={track} strokeDasharray={`${arcLen} ${circumference}`} transform={`rotate(135 ${c} ${c})`} />
        <circle
          className={s.value}
          cx={c}
          cy={c}
          r={track}
          strokeDasharray={`${valueLen} ${circumference}`}
          transform={`rotate(135 ${c} ${c})`}
          data-empty={valueLen === 0 || undefined}
        />
        {Array.from({ length: steps + 1 }, (_, k) => {
          const deg = angleOf(k);
          const long = mark === k;
          const a = polar(c, tickOuter + (long ? 1 : 0), deg);
          const b = polar(c, tickInner - (long ? 3 : 0), deg);
          return (
            <line
              key={k}
              className={s.tick}
              data-tone={ticks?.[k] ?? 'off'}
              data-mark={long || undefined}
              x1={a.x}
              y1={a.y}
              x2={b.x}
              y2={b.y}
              onPointerDown={(e) => {
                if (disabled) return;
                e.stopPropagation();
                (e.currentTarget.ownerSVGElement?.parentElement as HTMLElement | null)?.focus();
                set(k);
              }}
            />
          );
        })}
        <circle className={s.knob} cx={c} cy={c} r={knob} />
        <g className={s.indicator} style={{ transform: `rotate(${angleOf(v)}deg)`, transformOrigin: `${c}px ${c}px` }}>
          <line x1={c} y1={c - knob + 6} x2={c} y2={c - knob + 16} />
        </g>
      </svg>
      {children && <div className={s.readout}>{children}</div>}
    </div>
  );
}
