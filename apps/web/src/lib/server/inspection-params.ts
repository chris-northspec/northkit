import { RULE_TYPES, type DueQuery, type DueWindow, type RuleType } from '@northkit/core';
import type { Chip, Params } from '@/lib/list-filters';
import { hrefWith } from '@/lib/list-filters';

// The inspections list's address (S4, IN-4): which tab, which kind of inspection, which
// search. Shared by the page and its CSV, so the download is exactly what the screen shows.

export const TABS = ['month', 'overdue', 'soon', 'quarantined', 'certificates', 'all'] as const;
export type InspectionsTab = (typeof TABS)[number];

export const TAB_LABELS: Record<InspectionsTab, string> = {
  month: 'Due this month',
  overdue: 'Overdue',
  soon: 'Due in 30 days',
  quarantined: 'Quarantined',
  certificates: 'Certificates expired',
  all: 'All scheduled',
};

export function tabFrom(value: string | undefined): InspectionsTab {
  return (TABS as readonly string[]).includes(value ?? '') ? (value as InspectionsTab) : 'month';
}

export function dueQueryFrom(params: Params): Omit<DueQuery, 'siteIds'> {
  const tab = tabFrom(params.tab);
  const window: DueWindow = tab === 'quarantined' || tab === 'certificates' ? 'all' : tab;
  const type = (RULE_TYPES as readonly string[]).includes(params.type ?? '')
    ? (params.type as RuleType)
    : null;
  return {
    window,
    ruleType: type,
    q: params.q?.trim() || null,
    page: Math.max(1, Number(params.page) || 1),
  };
}

export function inspectionChips(params: Params, labels: Record<RuleType, string>): Chip[] {
  const chips: Chip[] = [];
  const base = { tab: params.tab, type: params.type, q: params.q };
  if (params.type && params.type in labels)
    chips.push({
      label: `Type: ${labels[params.type as RuleType]}`,
      removeHref: hrefWith('/inspections', base, { type: undefined, page: undefined }),
    });
  if (params.q?.trim())
    chips.push({
      label: `Search: ${params.q.trim()}`,
      removeHref: hrefWith('/inspections', base, { q: undefined, page: undefined }),
    });
  return chips;
}
