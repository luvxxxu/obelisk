'use client';

import { parseDateTimePhrase, type ISODate, type ISOTime } from '@obelisk/core';
import { DatePickerPanel as DatePickerView, TimePickerPanel as TimePickerView } from 'noon-ui';
import { clockNow } from '@/lib/clock';

/**
 * noon-ui's date panel with the app's clock and phrase parser ("다음 주 금요일", "내일 오후 3시").
 * A time already passed today makes a bare time mean tomorrow, so the parser gets the minutes now.
 */
export function DatePickerPanel({
  value,
  today,
  onPick,
  clearable = true,
  rangeStart,
  rangeEnd,
  min,
}: {
  value: ISODate | null;
  today: ISODate;
  /** `time` is set only when the typed phrase named one ("내일 오후 3시"). */
  onPick: (date: ISODate | null, time?: ISOTime) => void;
  clearable?: boolean;
  rangeStart?: ISODate | null;
  rangeEnd?: ISODate | null;
  min?: ISODate | null;
}) {
  return (
    <DatePickerView
      value={value}
      today={today}
      onPick={onPick}
      clearable={clearable}
      rangeStart={rangeStart}
      rangeEnd={rangeEnd}
      min={min}
      parse={(text) => {
        const now = clockNow();
        return parseDateTimePhrase(text, today, now.date === today ? now.minutes : null);
      }}
    />
  );
}

/**
 * noon-ui's time panel on the app's clock: with no value it opens on the coming full hour.
 */
export function TimePickerPanel({
  value,
  onPick,
  min,
  clearable = true,
}: {
  value: ISOTime | null;
  onPick: (time: ISOTime | null) => void;
  min?: ISOTime | null;
  clearable?: boolean;
}) {
  return <TimePickerView value={value} onPick={onPick} min={min} clearable={clearable} nowMinutes={clockNow().minutes} />;
}
