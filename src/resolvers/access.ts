// Who may make which call to the shared `ui` resolver. The employee portal, the HR panel, the home page and
// settings all use one resolver, so the module a call comes from decides what it may reach.

/** The only calls the employee's portal panel may make: its own request, nothing else. */
export const portalCalls = new Set(['portalView', 'portalAcknowledge', 'portalCompanion', 'portalAsk']);

/** Site-wide reads and settings: Jira administrators only. */
export const adminCalls = new Set(['compareRuleSets', 'setDefaults', 'openAsCase']);

/** Calls that change a case: the person must be able to edit the work item, not only see it. */
export const editCalls = new Set(['startCase', 'updateCase', 'recordEvent', 'setParty', 'addOverride']);

export type Need = 'refuse' | 'admin' | 'edit' | 'see';

export function needFor(call: string, moduleKey: string | undefined): Need {
  if (moduleKey === 'fh-portal') return portalCalls.has(call) ? 'see' : 'refuse';
  if (adminCalls.has(call)) return 'admin';
  if (editCalls.has(call)) return 'edit';
  return 'see';
}

/**
 * Settings that switch checks off or swap the rules are exceptions, so they need a project administrator:
 * redundancy, the rule set, the kind of case, and clearing gross misconduct (it drops the dismissal checks).
 */
export function settingsNeedAdmin(
  p: { redundancy?: boolean; ruleSetId?: string; caseType?: string; grossMisconduct?: boolean },
  current: { redundancy: boolean; ruleSetId: string; caseType?: string; grossMisconduct?: boolean },
): boolean {
  return (p.redundancy !== undefined && p.redundancy !== current.redundancy)
    || (p.ruleSetId !== undefined && p.ruleSetId !== current.ruleSetId)
    || (p.caseType !== undefined && p.caseType !== current.caseType)
    || (p.grossMisconduct === false && current.grossMisconduct === true);
}

/** Only real values reach the record. */
export const validCaseType = (v: unknown): v is 'disciplinary' | 'grievance' => v === 'disciplinary' || v === 'grievance';
export const validNation = (v: unknown): v is 'england-and-wales' | 'scotland' | 'northern-ireland' =>
  v === 'england-and-wales' || v === 'scotland' || v === 'northern-ireland';
