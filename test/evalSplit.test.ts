import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const root = join(__dirname, '..');
const lines = (f: string) => readFileSync(join(root, f), 'utf8').split('\n').map((l) => l.trim()).filter(Boolean);
const hasPython = (() => {
  try {
    execFileSync('python3', ['--version']);
    return true;
  } catch {
    return false;
  }
})();

describe('held-out split', () => {
  const held = lines('eval/heldout.ids.txt');
  const training = lines('eval/training.ids.txt');

  it('has 150 distinct judgments', () => {
    expect(held).toHaveLength(150);
    expect(new Set(held).size).toBe(150);
  });

  it('never contains an S8 or S5 judgment', () => {
    const excluded = new Set([...lines('data-pipeline/out/s8.ids.txt'), ...lines('data-pipeline/out/s5.training.ids.txt')]);
    expect(held.filter((l) => excluded.has(l))).toEqual([]);
  });

  it('does not overlap training', () => {
    const t = new Set(training);
    expect(held.filter((l) => t.has(l))).toEqual([]);
  });

  it('lists one canonical-text hash per held-out id, in the same order', () => {
    const sha = lines('eval/heldout.sha256').map((l) => l.split(/\s+/));
    expect(sha.map((x) => x[1])).toEqual(held);
    for (const [h] of sha) expect(h).toMatch(/^[0-9a-f]{64}$/);
  });

  it.runIf(hasPython && existsSync(join(root, 'data-pipeline/out/corpus.index.jsonl')))('the seed redraws the same ids from the committed corpus index', () => {
    const code = [
      'import sys, json',
      `sys.path.insert(0, ${JSON.stringify(join(root, 'data-pipeline'))})`,
      'import freeze',
      'rows = freeze.pool_rows()',
      `ex = freeze.ids(${JSON.stringify(join(root, 'data-pipeline/out/s8.ids.txt'))}) | freeze.ids(${JSON.stringify(join(root, 'data-pipeline/out/s5.training.ids.txt'))})`,
      'pick, _, _ = freeze.draw(rows, ex)',
      'print(json.dumps(pick))',
    ].join('\n');
    const pick = JSON.parse(execFileSync('python3', ['-c', code], { encoding: 'utf8' })) as string[];
    expect(pick).toEqual(held);
  });

  it.runIf(hasPython && existsSync(join(root, 'data-pipeline/out/corpus.index.jsonl')))('a different seed gives a different draw', () => {
    const code = [
      'import sys, json',
      `sys.path.insert(0, ${JSON.stringify(join(root, 'data-pipeline'))})`,
      'import freeze',
      `ex = freeze.ids(${JSON.stringify(join(root, 'data-pipeline/out/s8.ids.txt'))})`,
      'pick, _, _ = freeze.draw(freeze.pool_rows(), ex, seed=1)',
      'print(json.dumps(pick))',
    ].join('\n');
    const pick = JSON.parse(execFileSync('python3', ['-c', code], { encoding: 'utf8' })) as string[];
    expect(pick).not.toEqual(held);
  });
});
