import type { SearchQueryDto } from '@syncnote/shared';

export type SearchUpdatedRange = 'all' | '7d' | '30d' | '90d' | 'custom';

const UPDATED_RANGE_DAYS: Record<Exclude<SearchUpdatedRange, 'all' | 'custom'>, number> = {
  '7d': 7,
  '30d': 30,
  '90d': 90,
};

export function resolveUpdatedAfterIso(range: SearchUpdatedRange, nowMs = Date.now()): string | undefined {
  if (range === 'all' || range === 'custom') return undefined;
  return new Date(nowMs - UPDATED_RANGE_DAYS[range] * 24 * 60 * 60 * 1000).toISOString();
}

// Date controls express a calendar day in the reader's timezone. Include the entire end day.
function localDayToIso(value: string, endOfDay: boolean): string | undefined {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return undefined;
  const date = new Date(`${value}T${endOfDay ? '23:59:59.999' : '00:00:00.000'}`);
  const [year, month, day] = value.split('-').map(Number);
  if (date.getFullYear() !== year || date.getMonth() + 1 !== month || date.getDate() !== day) return undefined;
  return date.toISOString();
}

export function resolveSearchDateWindow(
  range: SearchUpdatedRange,
  startDate = '',
  endDate = '',
  nowMs = Date.now(),
): { updatedAfter?: string; updatedBefore?: string; error?: string } {
  if (range !== 'custom') return { updatedAfter: resolveUpdatedAfterIso(range, nowMs) };
  const updatedAfter = startDate ? localDayToIso(startDate, false) : undefined;
  const updatedBefore = endDate ? localDayToIso(endDate, true) : undefined;
  if ((startDate && !updatedAfter) || (endDate && !updatedBefore)) {
    return { error: '请输入有效的起始或结束日期。' };
  }
  if (startDate && endDate && startDate > endDate) {
    return { error: '起始日期不得晚于结束日期，请调整日期或清除时间筛选。' };
  }
  return { updatedAfter, updatedBefore };
}

type LocalSearchFilter = Pick<SearchQueryDto, 'isLocked' | 'tagId' | 'createdBy' | 'updatedAfter' | 'updatedBefore'>;

export function matchesLocalSearchFilters(
  doc: { isLocked?: boolean; tags?: string[]; createdBy?: string | null; updatedAt?: string },
  criteria: LocalSearchFilter,
): boolean {
  if (criteria.isLocked !== undefined && Boolean(doc.isLocked) !== criteria.isLocked) return false;
  if (criteria.tagId && !doc.tags?.includes(criteria.tagId)) return false;
  if (criteria.createdBy && doc.createdBy !== criteria.createdBy) return false;
  if (criteria.updatedAfter || criteria.updatedBefore) {
    const time = Date.parse(doc.updatedAt ?? '');
    if (!Number.isFinite(time)) return false;
    if (criteria.updatedAfter && time < Date.parse(criteria.updatedAfter)) return false;
    if (criteria.updatedBefore && time > Date.parse(criteria.updatedBefore)) return false;
  }
  return true;
}
