import { beforeEach, vi } from 'vitest';
import { portalView } from '../src/engine/portalView';
import { cleanDismissal, ev, withEvents } from './caseBuilder';

vi.mock('@forge/api', () => ({ default: { asApp: vi.fn(), asUser: vi.fn() }, route: (s: TemplateStringsArray, ...v: unknown[]) => s.reduce((a, x, i) => a + x + (i < v.length ? String(v[i]) : ''), '') }));
vi.mock('@forge/sql', () => ({ sql: {}, migrationRunner: { enqueue: () => ({ run: async () => [] }) } }));
vi.mock('@forge/realtime', () => ({ publishGlobal: vi.fn() }));

const store = { loadCase: vi.fn(), statusName: vi.fn(), appendAudit: vi.fn(), jiraInvolvement: vi.fn(async () => []) };
vi.mock('../src/resolvers/caseStore', () => ({ loadCase: (...a: unknown[]) => store.loadCase(...a) }));
vi.mock('../src/resolvers/audit', () => ({ appendAudit: (...a: unknown[]) => store.appendAudit(...a) }));
vi.mock('../src/resolvers/involvement', async (orig) => ({ ...(await orig<object>()), jiraInvolvement: (...a: unknown[]) => store.jiraInvolvement(...(a as [])) }));
vi.mock('../src/resolvers/jira', async (orig) => ({ ...(await orig<object>()), statusName: (...a: unknown[]) => store.statusName(...a), londonToday: () => '2026-12-01' }));

const { validate, targetForStatus } = await import('../src/resolvers/validator');
const { companionWindow, explain } = await import('../src/resolvers/actions');
const { noteHeading, plainText } = await import('../src/resolvers/involvement');
const { liveFacts } = await import('../src/resolvers/openCase');

const stored = (facts = cleanDismissal()) => ({ meta: { issueId: '1', issueKey: 'HR-1', replayOf: null, playAccount: null, openedOn: '2026-11-01' }, facts });

beforeEach(() => {
  store.loadCase.mockReset();
  store.statusName.mockReset();
  store.appendAudit.mockReset();
});

describe('which statuses are guarded', () => {
  it.each([
    ['Outcome Determination', 'outcome'],
    ['Determine outcome', 'outcome'],
    ['Dismissed', 'dismissal'],
    ['Appeal decided', 'appeal_decided'],
    ['Appeal outcome', 'appeal_decided'],
    ['Grievance outcome', 'grievance_outcome'],
    ['Done', 'close'],
    ['Closed', 'close'],
    ['Resolved', 'close'],
    ['Under investigation', null],
    ['In Review', null],
    ['Assessment', null],
  ])('%s → %s', (name, target) => expect(targetForStatus(name)).toBe(target));
});

describe('the Jira validator', () => {
  const args = { issue: { id: 1, key: 'HR-1' }, transition: { to: { id: '10314' } }, user: { accountId: 'u' } };

  it('lets an untracked request close or move to an unguarded status', async () => {
    store.loadCase.mockResolvedValue(null);
    store.statusName.mockResolvedValue('Done');
    expect(await validate(args)).toEqual({ result: true });
    store.statusName.mockResolvedValue('In Review');
    expect(await validate(args)).toEqual({ result: true });
  });

  it('refuses an outcome on a case whose procedure was never started', async () => {
    store.loadCase.mockResolvedValue(null);
    for (const name of ['Outcome Determination', 'Dismissed', 'Appeal decided', 'Grievance outcome']) {
      store.statusName.mockResolvedValue(name);
      const r = await validate(args);
      expect(r.result).toBe(false);
      expect(r.errorMessage).toMatch(/procedure hasn't been started/);
    }
  });

  it('refuses a dismissal with no right of appeal, with the paragraph', async () => {
    const f = cleanDismissal();
    f.events = f.events.map((e) => (e.kind === 'decision_sent' ? { ...e, decision: { inWriting: true, reasons: true } } : e));
    store.loadCase.mockResolvedValue(stored(f));
    store.statusName.mockResolvedValue('Outcome Determination');
    const r = await validate(args);
    expect(r.result).toBe(false);
    expect(r.errorMessage).toContain('¶22');
    expect(store.appendAudit).toHaveBeenCalledWith('1', 'transition_refused', expect.objectContaining({ target: 'outcome' }));
  });

  it('allows a case done by the book and audits it', async () => {
    store.loadCase.mockResolvedValue(stored());
    store.statusName.mockResolvedValue('Outcome Determination');
    expect(await validate(args)).toEqual({ result: true });
    expect(store.appendAudit).toHaveBeenCalledWith('1', 'transition_allowed', expect.anything());
  });

  it('ignores transitions to statuses it does not guard', async () => {
    store.loadCase.mockResolvedValue(stored(withEvents(cleanDismissal(), ev('appeal_heard', '2026-11-30', { by: 'p-inv' }))));
    store.statusName.mockResolvedValue('In Review');
    expect(await validate(args)).toEqual({ result: true });
  });

  it('fails closed with an error reference', async () => {
    store.loadCase.mockRejectedValue(new Error('SQL down'));
    const r = await validate(args);
    expect(r.result).toBe(false);
    expect(r.errorMessage).toMatch(/couldn't check this step \(error ref FH-/);
  });
});

describe('Rovo and MCP answers that need no case', () => {
  it('works out the s.10 window over Christmas in Scotland', () => {
    const a = companionWindow({ proposedDate: '2026-12-24', nation: 'scotland' });
    expect(a).toContain('end Wed 6 Jan 2027');
    expect(a).toContain('Mon 4 Jan (2nd January)');
  });
  it('rejects a bad date', () => {
    expect(companionWindow({ proposedDate: '24/12/2026' })).toMatch(/YYYY-MM-DD/);
  });
  it('explains a rule with its verbatim words and source', () => {
    const a = explain({ ruleId: 'DG2015-appeal-independent' });
    expect(a).toContain('paragraph 27');
    expect(a).toContain('not previously been involved in the case');
    expect(a).toContain('https://www.acas.org.uk/');
  });
});

describe('reading Jira comments', () => {
  it('finds the date a replayed note records', () => {
    expect(noteHeading('Investigation note, Thu 3 Dec 2026: the manager interviewed two witnesses')).toEqual({ label: 'investigation note', on: '2026-12-03' });
    expect(noteHeading('Just a comment')).toBeNull();
  });
  it('flattens rich text', () => {
    expect(plainText({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] }] })).toBe('a b');
  });
});

describe('the employee portal never shows findings', () => {
  it('turns a missed step into "in progress" and carries no reasons or quotes', () => {
    const f = cleanDismissal();
    f.events = f.events.map((e) => (e.kind === 'decision_sent' ? { ...e, quote: 'The respondent found the allegation of theft proven', decision: { inWriting: true, reasons: true } } : e));
    const v = portalView(f, '2026-11-30');
    const text = JSON.stringify(v);
    expect(text).not.toMatch(/theft|allegation|proven|breach|Manager/);
    expect(v.stations.find((s) => s.id === 'appeal_offered')?.state).toBe('in_progress');
  });
  it('offers to acknowledge a letter once it has been sent, and only once', () => {
    const v = portalView(cleanDismissal(), '2026-11-30');
    expect(v.stations.find((s) => s.id === 'written_notice')?.canAcknowledge).toBe(true);
    const acked = portalView(withEvents(cleanDismissal(), ev('acknowledged', '2026-11-13', { station: 'written_notice', source: 'portal' })), '2026-11-30');
    expect(acked.stations.find((s) => s.id === 'written_notice')).toMatchObject({ canAcknowledge: false, acknowledgedOn: '2026-11-13' });
  });
});

describe('opening a replay as a live case', () => {
  const entry = {
    id: 'R1',
    title: 't',
    caseNo: '1/2020',
    tribunal: 'x',
    decisionDate: '2020-06-01',
    url: 'https://www.gov.uk/',
    upliftSentence: null,
    upliftPct: null,
    findingSentence: 'f',
    facts: { ...cleanDismissal(), events: [...cleanDismissal().events.filter((e) => e.kind !== 'decision_sent' && e.kind !== 'hearing_held')] },
    expected: { refuseOn: '2026-11-19', ruleId: 'DG2015-hearing' },
    liveCutAfter: undefined,
  };
  it('gives the investigator role to the person playing and removes every other account', () => {
    const { facts } = liveFacts(entry, '2027-01-05', 'acc-judge');
    const inv = facts.parties.find((p) => p.role === 'investigator');
    expect(inv?.accountId).toBe('acc-judge');
    expect(facts.parties.filter((p) => p.accountId && p.role !== 'investigator')).toEqual([]);
  });
  it('ends on today and keeps the proposed meeting in the future', () => {
    const { facts } = liveFacts(entry, '2027-01-05', 'acc-judge');
    const last = facts.events.map((e) => e.on as string).sort().at(-1);
    expect(last).toBe('2027-01-05');
    const proposed = facts.events.find((e) => e.kind === 'hearing_proposed');
    expect(proposed?.meetingOn && proposed.meetingOn > '2027-01-05').toBe(true);
  });
});

describe('Rovo and MCP record letters only through the panel', () => {
  it('refuses a decision or invitation with a date alone', async () => {
    const { recordEvent } = await import('../src/resolvers/actions');
    for (const kind of ['decision_sent', 'notice_sent', 'grievance_outcome_sent']) {
      expect(await recordEvent({ issueKey: 'HR-1', kind, date: '2026-12-01' })).toMatch(/^Not recorded: record this letter on the case's Procedure panel/);
    }
  });
});
