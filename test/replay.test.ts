import { replayFrames } from '../src/engine/replay';
import { cleanDismissal, ev, withEvents } from './caseBuilder';

describe('replaying a case day by day', () => {
  it('refuses on the day the investigator heard the appeal, and not before', () => {
    const f = withEvents(cleanDismissal(), ev('appeal_lodged', '2026-11-25'), ev('appeal_heard', '2026-12-03', { by: 'p-inv' }));
    const frames = replayFrames(f);
    const refused = frames.filter((x) => x.refusal);
    expect(refused.map((x) => x.on)).toEqual(['2026-12-03']);
    expect(refused[0]!.refusal!.ruleIds).toContain('DG2015-appeal-independent');
  });
  it('refuses a dismissal letter with no right of appeal on the day it went out', () => {
    const f = cleanDismissal();
    f.events = f.events.map((e) => (e.kind === 'decision_sent' ? { ...e, decision: { inWriting: true, reasons: true, rightOfAppeal: false } } : e));
    const frames = replayFrames(f);
    expect(frames.find((x) => x.refusal)?.on).toBe('2026-11-23');
  });
  it("doesn't count a step the findings never mention as missed", () => {
    const f = cleanDismissal();
    f.events = f.events.filter((e) => e.kind !== 'notice_sent');
    expect(replayFrames(f).every((x) => !x.refusal)).toBe(true);
  });
});
