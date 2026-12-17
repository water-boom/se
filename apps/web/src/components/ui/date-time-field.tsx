import * as React from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '../../lib/utils';
import { Popover, PopoverContent, PopoverTrigger } from './popover';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './select';

export interface DateTimeFieldProps {
  type?: 'date' | 'datetime-local' | 'time';
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  'aria-label'?: string;
  size?: 'sm' | 'md';
  invalid?: boolean;
  disabled?: boolean;
  clearable?: boolean;
  className?: string;
}

const WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];
const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'));
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));

function pad2(value: number): string {
  return String(value).padStart(2, '0');
}

function formatDateStr(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function parseDatePart(value: string): Date | null {
  if (!value) return null;
  const [y, m, d] = value.slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return null;
  const date = new Date(y, m - 1, d);
  return Number.isNaN(date.getTime()) ? null : date;
}

function formatDisplayValue(value: string, type: DateTimeFieldProps['type']): string {
  if (!value) return '';
  if (type === 'datetime-local') return value.replace('T', ' ').slice(0, 16);
  return value;
}

function buildCalendarCells(viewMonth: Date): Array<{ date: Date; inMonth: boolean }> {
  const year = viewMonth.getFullYear();
  const month = viewMonth.getMonth();
  const firstWeekday = (new Date(year, month, 1).getDay() + 6) % 7; // Monday-first
  const start = new Date(year, month, 1 - firstWeekday);
  return Array.from({ length: 42 }, (_, index) => {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + index);
    return { date, inMonth: date.getMonth() === month };
  });
}

export const DateTimeField = React.forwardRef<HTMLButtonElement, DateTimeFieldProps>(
  (
    {
      type = 'date',
      value,
      onChange,
      placeholder = '选择日期',
      'aria-label': ariaLabel,
      size = 'md',
      invalid = false,
      disabled = false,
      clearable = true,
      className,
    },
    ref,
  ) => {
    const [open, setOpen] = React.useState(false);
    const selectedDate = parseDatePart(value);
    const [viewMonth, setViewMonth] = React.useState<Date>(() => {
      const base = selectedDate || new Date();
      return new Date(base.getFullYear(), base.getMonth(), 1);
    });

    const selectedDateStr = selectedDate ? formatDateStr(selectedDate) : '';
    const hourValue = type === 'datetime-local' && value.includes('T') ? value.slice(11, 13) : '00';
    const minuteValue = type === 'datetime-local' && value.includes('T') ? value.slice(14, 16) : '00';
    const todayStr = formatDateStr(new Date());
    const cells = React.useMemo(() => buildCalendarCells(viewMonth), [viewMonth]);

    const handleOpenChange = (nextOpen: boolean) => {
      if (nextOpen) {
        const base = parseDatePart(value) || new Date();
        setViewMonth(new Date(base.getFullYear(), base.getMonth(), 1));
      }
      setOpen(nextOpen);
    };

    const updateDateTime = (dateStr: string, hh: string, mm: string) => {
      onChange(`${dateStr}T${hh}:${mm}`);
    };

    const selectDay = (day: Date) => {
      const dateStr = formatDateStr(day);
      if (type === 'datetime-local') {
        updateDateTime(dateStr, hourValue, minuteValue);
      } else {
        onChange(dateStr);
        setOpen(false);
      }
    };

    const selectTodayOrNow = () => {
      const now = new Date();
      const dateStr = formatDateStr(now);
      if (type === 'datetime-local') {
        updateDateTime(dateStr, pad2(now.getHours()), pad2(now.getMinutes()));
        setOpen(false);
      } else {
        onChange(dateStr);
        setOpen(false);
      }
    };

    const display = formatDisplayValue(value, type);
    const monthLabel = `${viewMonth.getFullYear()} 年 ${viewMonth.getMonth() + 1} 月`;

    return (
      <Popover open={open} onOpenChange={handleOpenChange}>
        <PopoverTrigger asChild>
          <button
            ref={ref}
            type="button"
            disabled={disabled}
            aria-label={ariaLabel}
            aria-haspopup="dialog"
            aria-expanded={open}
            aria-invalid={invalid || undefined}
            className={cn(
              'nt-focus flex w-full min-w-0 items-center justify-between gap-2 rounded-md border bg-surface text-left transition-colors hover:border-ink-subtle focus:border-focus disabled:cursor-not-allowed disabled:opacity-55',
              size === 'sm' ? 'h-8 px-2 text-xs' : 'h-9 px-2.5 text-[13px]',
              invalid ? 'border-status-danger' : 'border-control',
              className,
            )}
          >
            <span className={cn('truncate', value ? 'text-ink' : 'text-ink-subtle')}>
              {display || placeholder}
            </span>
            <CalendarDays size={14} className="shrink-0 text-ink-subtle" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" className="z-[80] w-[292px] max-w-[calc(100vw-16px)] p-3">
          <div className="mb-2 flex items-center justify-between">
            <button
              type="button"
              aria-label="上个月"
              onClick={() => setViewMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() - 1, 1))}
              className="nt-focus grid h-7 w-7 place-items-center rounded-md text-ink-muted transition-colors hover:bg-hover hover:text-ink"
            >
              <ChevronLeft size={15} aria-hidden="true" />
            </button>
            <span className="text-[13px] font-semibold tabular-nums text-ink">{monthLabel}</span>
            <button
              type="button"
              aria-label="下个月"
              onClick={() => setViewMonth((prev) => new Date(prev.getFullYear(), prev.getMonth() + 1, 1))}
              className="nt-focus grid h-7 w-7 place-items-center rounded-md text-ink-muted transition-colors hover:bg-hover hover:text-ink"
            >
              <ChevronRight size={15} aria-hidden="true" />
            </button>
          </div>

          <div className="grid grid-cols-7 gap-0.5 text-center">
            {WEEKDAYS.map((weekday) => (
              <span key={weekday} className="py-1 text-[11px] font-medium text-ink-subtle">
                {weekday}
              </span>
            ))}
            {cells.map(({ date, inMonth }) => {
              const dateStr = formatDateStr(date);
              const isSelected = Boolean(selectedDateStr) && dateStr === selectedDateStr;
              const isToday = dateStr === todayStr;
              return (
                <button
                  key={dateStr}
                  type="button"
                  aria-label={`${date.getFullYear()}年${date.getMonth() + 1}月${date.getDate()}日`}
                  aria-pressed={isSelected}
                  onClick={() => selectDay(date)}
                  className={cn(
                    'nt-focus h-8 w-full rounded-md text-xs tabular-nums transition-colors',
                    isSelected
                      ? 'bg-accent-btn font-semibold text-white hover:bg-accent-btn-hover'
                      : isToday
                        ? 'font-semibold text-accent ring-1 ring-inset ring-accent-border hover:bg-accent-soft'
                        : cn('hover:bg-hover', inMonth ? 'text-ink' : 'text-ink-subtle/70'),
                  )}
                >
                  {date.getDate()}
                </button>
              );
            })}
          </div>

          {type === 'datetime-local' && (
            <div className="mt-2.5 flex items-center gap-2 border-t border-line pt-2.5">
              <span className="shrink-0 text-[11.5px] font-medium text-ink-muted">时间</span>
              <div className="grid min-w-0 flex-1 grid-cols-2 gap-1.5">
                <Select
                  value={hourValue}
                  onValueChange={(nextHour) => {
                    const datePart = selectedDateStr || todayStr;
                    updateDateTime(datePart, nextHour, minuteValue);
                  }}
                >
                  <SelectTrigger aria-label="小时" className="h-8 text-xs">
                    <SelectValue>{hourValue}</SelectValue>
                  </SelectTrigger>
                  <SelectContent className="z-[90] max-h-56">
                    {HOURS.map((hour) => (
                      <SelectItem key={hour} value={hour}>
                        {hour}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={minuteValue}
                  onValueChange={(nextMinute) => {
                    const datePart = selectedDateStr || todayStr;
                    updateDateTime(datePart, hourValue, nextMinute);
                  }}
                >
                  <SelectTrigger aria-label="分钟" className="h-8 text-xs">
                    <SelectValue>{minuteValue}</SelectValue>
                  </SelectTrigger>
                  <SelectContent className="z-[90] max-h-56">
                    {MINUTES.map((minute) => (
                      <SelectItem key={minute} value={minute}>
                        {minute}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          <div className="mt-2.5 flex items-center justify-between border-t border-line pt-2.5">
            <button
              type="button"
              disabled={!value || !clearable}
              onClick={() => {
                onChange('');
                setOpen(false);
              }}
              className="nt-focus rounded px-1 py-0.5 text-xs text-ink-muted transition-colors hover:text-ink disabled:pointer-events-none disabled:opacity-40"
            >
              清除
            </button>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={selectTodayOrNow}
                className="nt-focus rounded px-1.5 py-0.5 text-xs font-medium text-accent transition-colors hover:bg-accent-soft"
              >
                {type === 'datetime-local' ? '现在' : '今天'}
              </button>
              {type === 'datetime-local' && (
                <button
                  type="button"
                  onClick={() => {
                    const datePart = selectedDateStr || todayStr;
                    updateDateTime(datePart, hourValue, minuteValue);
                    setOpen(false);
                  }}
                  className="nt-focus rounded bg-accent-btn px-2.5 py-1 text-xs font-medium text-white transition-colors hover:bg-accent-btn-hover"
                >
                  确定
                </button>
              )}
            </div>
          </div>
        </PopoverContent>
      </Popover>
    );
  },
);
DateTimeField.displayName = 'DateTimeField';
