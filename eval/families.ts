// Rule families used in the benchmark tables. Keyed by the 2015 Code rule ids the engine evaluates.

export const families: Record<string, string[]> = {
  notice: ['DG2015-written-notice', 'DG2015-evidence', 'DG2015-right-accompanied'],
  hearing: ['DG2015-hearing'],
  companion: ['DG2015-companion-postpone'],
  investigation: ['DG2015-investigate', 'DG2015-separate-investigator'],
  decision: ['DG2015-decision-writing'],
  appeal: ['DG2015-dismissal-appeal', 'DG2015-appeal-any', 'DG2015-appeal-delay', 'DG2015-appeal-result'],
  independence: ['DG2015-appeal-independent', 'DG2015-g-appeal-independent'],
  grievance: ['DG2015-g-handler', 'DG2015-g-meeting', 'DG2015-g-decision', 'DG2015-g-appeal-result'],
};

export function familyOf(ruleId: string): string {
  for (const [name, ids] of Object.entries(families)) if (ids.includes(ruleId)) return name;
  return 'other';
}
