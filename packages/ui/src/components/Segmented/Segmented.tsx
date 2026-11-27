'use client';

import type { ComponentProps } from 'react';
import { cx } from '../../lib/cx';
import s from './Segmented.module.css';

export type SegmentedControlProps = ComponentProps<'div'> & {
  /** 30px instead of 36px. */
  size?: 'sm' | 'md';
  /** Stretch to the full width, segments sharing it equally. */
  full?: boolean;
};

/**
 * Muted pill holding a few <Segment>s. Give it the role that fits: `group` (toggle buttons with
 * aria-pressed), `tablist` (tabs with aria-selected) or `radiogroup`.
 */
export function SegmentedControl({ size, full, className, ...rest }: SegmentedControlProps) {
  return <div className={cx(s.segmented, className)} data-size={size === 'sm' ? 'sm' : undefined} data-full={full ? 'true' : undefined} {...rest} />;
}

export type SegmentProps = ComponentProps<'button'> & {
  /**
   * The chosen segment. Sets data-active; set the matching ARIA state yourself
   * (aria-pressed, aria-selected or aria-checked), which also draws it as chosen.
   */
  active?: boolean;
};

/** One choice in a SegmentedControl. */
export function Segment({ active, className, type, ...rest }: SegmentProps) {
  return <button type={type ?? 'button'} className={cx(s.segment, className)} data-active={active ? 'true' : undefined} {...rest} />;
}
