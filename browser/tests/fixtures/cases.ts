// Loopfolio A03: the F02-F05 inputs from reports/loopfolio/build/cases.md.
// These are inputs only. The expected values live in ../oracle/expected.json and are not derived from this file.
import type { StoreSpec } from './builders.ts';

const base = { zone: 'Africa/Lagos', createdUtc: '2024-01-01T00:00:00Z', cutoffUtc: '2026-01-15T12:00:00Z' } as const;

const f02Counts = { '2025-01-01': 3, '2025-01-02': 2, '2025-02-01': 5 };
const f03Counts = { '2024-01-01': 3, '2024-01-02': 2, '2024-02-01': 5, '2024-02-29': 1 };

export const cases = {
  /** F02: complete 2025 with one tied peak. */
  f02: (shiftDays = 0): StoreSpec => ({ ...base, calendars: [{ year: 2025, counts: f02Counts }], shiftDays }),
  /** F03: the same shape in leap year 2024, plus Feb 29. */
  f03: (shiftDays = 0): StoreSpec => ({ ...base, calendars: [{ year: 2024, counts: f03Counts }], shiftDays }),
  /** F03: a full year with no activity. */
  f03Empty: (shiftDays = 0): StoreSpec => ({ ...base, calendars: [{ year: 2024, counts: {} }], shiftDays }),
  /** F03: a year with one positive date. */
  f03Single: (shiftDays = 0): StoreSpec => ({ ...base, calendars: [{ year: 2024, counts: { '2024-02-29': 1 } }], shiftDays }),
  /** F04: F02 with Jan 2 removed from the rows and from the receipt. */
  f04MissingDate: (shiftDays = 0): StoreSpec => ({ ...base, calendars: [{ year: 2025, counts: f02Counts, omit: ['2025-01-02'] }], shiftDays }),
  /** F04: F02 with three known organizations. The third is blocked. Each organization owns exactly one repository. */
  f04BlockedOrganization: (shiftDays = 0): StoreSpec => ({
    ...base,
    calendars: [{ year: 2025, counts: f02Counts }],
    organizations: [{ id: 11, login: 'org-alpha' }, { id: 12, login: 'org-bravo' }, { id: 13, login: 'org-charlie' }],
    repositories: [
      { id: 101, ownerId: 11, fullName: 'org-alpha/one' },
      { id: 102, ownerId: 12, fullName: 'org-bravo/two' },
      { id: 103, ownerId: 13, fullName: 'org-charlie/three', blocked: true }
    ],
    commits: [
      { sha: 'fictional-alpha-0001', authoredUtc: '2025-01-01T09:00:00Z', repositoryId: 101 },
      { sha: 'fictional-bravo-0001', authoredUtc: '2025-02-01T09:00:00Z', repositoryId: 102 }
    ],
    shiftDays
  }),
  /** F05: one authored commit at 23:30 UTC on 31 December 2024, and a full 2025 of verified native zeros. */
  f05: (zone: string, shiftDays = 0): StoreSpec => ({
    ...base,
    zone,
    calendars: [{ year: 2025, counts: {} }],
    repositories: [{ id: 10, ownerId: 1, fullName: 'ayo-fictional/midnight' }],
    commits: [{ sha: 'fictional-midnight-0001', authoredUtc: '2024-12-31T23:30:00Z', repositoryId: 10 }],
    shiftDays
  })
};
