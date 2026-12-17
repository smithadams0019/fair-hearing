// Rule sets are data: verbatim quotes with their source, versioned in git and checked against the
// fetched source texts in test/ruleQuotes.test.ts.

import acas2015 from './rules/acas2015.json';
import acasDraft2026 from './rules/acasDraft2026.json';
import type { Rule, RuleSet, RuleSetId } from './types';

const sets: Record<RuleSetId, RuleSet> = {
  'UK-ACAS-DG-2015': acas2015 as RuleSet,
  'UK-ACAS-DG-2026-DRAFT': acasDraft2026 as RuleSet,
};

export function getRuleSet(id: RuleSetId): RuleSet {
  const set = sets[id];
  if (!set) throw new Error(`Unknown rule set ${id}`);
  return set;
}

export function allRuleSets(): RuleSet[] {
  return Object.values(sets);
}

export function findRule(ruleId: string): Rule | undefined {
  for (const set of Object.values(sets)) {
    const hit = set.rules.find((r) => r.id === ruleId);
    if (hit) return hit;
  }
  return undefined;
}
