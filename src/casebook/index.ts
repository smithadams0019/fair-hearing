// The replays shipped with the app. Each file is built by data-pipeline/ from a published judgment.
import type { CasebookEntry } from './casebookTypes';
import r1 from './r1.json';
import r2 from './r2.json';
import r3 from './r3.json';

export const casebook: CasebookEntry[] = [r1 as CasebookEntry, r2 as CasebookEntry, r3 as CasebookEntry];
