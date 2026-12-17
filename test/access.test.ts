import { describe, expect, it } from 'vitest';
import { needFor, settingsNeedAdmin } from '../src/resolvers/access';

describe('who may call what', () => {
  it('lets the portal reach only its own request', () => {
    for (const c of ['portalView', 'portalAcknowledge', 'portalCompanion', 'portalAsk']) expect(needFor(c, 'fh-portal')).toBe('see');
    for (const c of ['auditExport', 'listCases', 'getCase', 'recordEvent', 'updateCase', 'compareRuleSets', 'setDefaults', 'openAsCase', 'searchUsers'])
      expect(needFor(c, 'fh-portal')).toBe('refuse');
  });
  it('keeps site-wide calls for administrators and changes for editors', () => {
    expect(needFor('setDefaults', 'fh-rulebook')).toBe('admin');
    expect(needFor('openAsCase', 'fh-casebook')).toBe('admin');
    expect(needFor('compareRuleSets', 'fh-rulebook')).toBe('admin');
    expect(needFor('recordEvent', 'fh-rail')).toBe('edit');
    expect(needFor('updateCase', 'fh-rail')).toBe('edit');
    expect(needFor('getCase', 'fh-rail')).toBe('see');
  });
  it('treats switching checks off or swapping the rules as an exception', () => {
    const cur = { redundancy: false, ruleSetId: 'UK-ACAS-DG-2015' };
    expect(settingsNeedAdmin({ redundancy: true }, cur)).toBe(true);
    expect(settingsNeedAdmin({ ruleSetId: 'UK-ACAS-DG-2026-DRAFT' }, cur)).toBe(true);
    expect(settingsNeedAdmin({ redundancy: false, ruleSetId: 'UK-ACAS-DG-2015' }, cur)).toBe(false);
    expect(settingsNeedAdmin({}, cur)).toBe(false);
  });
});

describe('settings that switch checks off', () => {
  const cur = { redundancy: false, ruleSetId: 'UK-ACAS-DG-2015', caseType: 'disciplinary', grossMisconduct: true };
  it('treat a new case type and clearing gross misconduct as exceptions', () => {
    expect(settingsNeedAdmin({ caseType: 'grievance' }, cur)).toBe(true);
    expect(settingsNeedAdmin({ grossMisconduct: false }, cur)).toBe(true);
    expect(settingsNeedAdmin({ grossMisconduct: true, caseType: 'disciplinary' }, cur)).toBe(false);
  });
});

import { sharedWith } from '../src/resolvers/openCase';
describe('a workflow shared with other projects', () => {
  it('is recognised and left alone', () => {
    expect(sharedWith([{ projectId: '10204' }, { projectId: '10300' }], '10204')).toBe(true);
    expect(sharedWith([{ projectId: '10204' }], '10204')).toBe(false);
    expect(sharedWith(undefined, '10204')).toBe(false);
  });
});
