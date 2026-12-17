import { CircleCheck, CircleHelp, Clock, ShieldAlert } from 'lucide-react';
import { Badge } from '../ui';
import type { KnowledgeReviewDisplayStatus } from './knowledgeReviewStatus';

const DISPLAY = {
  VERIFIED: { label: '已核验', icon: CircleCheck, variant: 'ready' },
  UNVERIFIED: { label: '未核验', icon: CircleHelp, variant: 'neutral' },
  NEEDS_REVIEW: { label: '待复审', icon: ShieldAlert, variant: 'wip' },
  UNKNOWN: { label: '核验状态未确认', icon: Clock, variant: 'subtle' },
} as const;

export function KnowledgeReviewBadge({ status }: { status: KnowledgeReviewDisplayStatus }) {
  const { label, icon: Icon, variant } = DISPLAY[status];
  return (
    <Badge variant={variant} className="shrink-0 gap-1 whitespace-nowrap px-1.5 py-[2px] text-[11px] leading-[1.35]">
      <Icon size={12} aria-hidden="true" />
      {label}
    </Badge>
  );
}
