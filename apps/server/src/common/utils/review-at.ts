import { BadRequestException } from '@nestjs/common';
import { isISO8601 } from 'class-validator';

/** Parse and validate an optional ISO 8601 reviewAt input (`null` clears it, `undefined` leaves unchanged). */
export function parseReviewAtInput(
  value: string | null | undefined,
): Date | null | undefined {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (typeof value !== 'string') {
    throw new BadRequestException('复审时间格式无效');
  }
  const trimmed = value.trim();
  if (!trimmed || !isISO8601(trimmed, { strict: true })) {
    throw new BadRequestException('复审时间必须为有效的 ISO 8601 日期字符串');
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new BadRequestException('复审时间格式无效');
  }
  return parsed;
}

/** Serialize Date | string | null into an ISO string or null for API responses. */
export function formatReviewAt(
  value: Date | string | null | undefined,
): string | null {
  if (!value) return null;
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof (value as any)?.toISOString === 'function') {
    return (value as any).toISOString();
  }
  return String(value);
}
