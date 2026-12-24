// Subjects: two branches of a VTU scheme side by side, from the official scheme documents.

import { sectionHead, block } from '../classroom/util.js';
import { branchCompare } from '../app/subjects.js';

export function mountSubjects(host) {
  host.append(
    sectionHead({
      kicker: 'VTU catalogue',
      title: 'Subjects by branch',
      text: 'Close branches share most subjects and differ in a few. Pick any two to see exactly which.',
    }),
    block({ kicker: 'Compare', title: 'Two branches, semester by semester', text: 'Taken from the scheme documents and correction circulars on vtu.ac.in.', body: branchCompare({ schemes: ['2025', '2022', '2021', '2018'] }) }),
  );
}
