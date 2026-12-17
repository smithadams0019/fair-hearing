import { describe, expect, it } from 'vitest';
import { wordDiff } from '../src/ui/wordDiff';

const join = (parts: ReturnType<typeof wordDiff>, keep: 'gone' | 'added') =>
  parts.filter((p) => p.kind === 'same' || p.kind === keep).map((p) => p.text).join(' ');

describe('wordDiff', () => {
  it('rebuilds both wordings exactly', () => {
    const before = 'The appeal should be dealt with impartially and, wherever possible, by a manager who has not previously been involved in the case.';
    const after = 'Wherever possible it should be dealt with by a manager who has not previously been involved in the case.';
    const parts = wordDiff(before, after);
    expect(join(parts, 'gone')).toBe(before);
    expect(join(parts, 'added')).toBe(after);
  });
  it('marks a single swapped word', () => {
    expect(wordDiff('where practicable, different people', 'where possible, different people')).toEqual([
      { kind: 'same', text: 'where' },
      { kind: 'gone', text: 'practicable,' },
      { kind: 'added', text: 'possible,' },
      { kind: 'same', text: 'different people' },
    ]);
  });
  it('handles identical, empty and fully new text', () => {
    expect(wordDiff('a b', 'a b')).toEqual([{ kind: 'same', text: 'a b' }]);
    expect(wordDiff('', 'new words')).toEqual([{ kind: 'added', text: 'new words' }]);
    expect(wordDiff('old words', '')).toEqual([{ kind: 'gone', text: 'old words' }]);
  });
});
