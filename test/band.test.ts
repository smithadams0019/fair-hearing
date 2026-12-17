import { upliftBand, type CorpusStats } from '../src/engine/band';

const corpus: CorpusStats = {
  split: 'training',
  builtAt: null,
  nJudgments: 10,
  rules: {
    'DG2015-dismissal-appeal': { nJudgments: 8, nUplift: 5, p25: 10, median: 15, p75: 20, judgments: [] },
    'DG2015-appeal-independent': { nJudgments: 4, nUplift: 3, p25: 15, median: 20, p75: 25, judgments: [] },
  },
};

describe('the uplift band', () => {
  it('is empty when nothing is breached', () => {
    expect(upliftBand([], corpus)).toBeNull();
  });
  it('spans the quartiles of the breached rules', () => {
    const b = upliftBand(
      [
        { ruleId: 'DG2015-dismissal-appeal', verdict: 'breached', reason: '', on: null },
        { ruleId: 'D26-appeal-independent', verdict: 'breached', reason: '', on: null },
      ],
      corpus,
    );
    expect(b).toMatchObject({ low: 10, high: 25, median: 15, nUplift: 5, nJudgments: 8 });
  });
  it('ignores overridden and unrelated rules', () => {
    expect(upliftBand([{ ruleId: 'DG2015-dismissal-appeal', verdict: 'overridden', reason: '', on: null }], corpus)).toBeNull();
  });
});
