# Loopfolio A03 analytics oracle

Frozen expectations for cases F02 to F05. The case sheet is `reports/loopfolio/build/cases.md` in the private handoff. Git ignores that folder, so a fresh clone does not hold it. `expected.json` repeats each case it uses. The oracle compares hand-calculated values with the local engine in `src/analytics/`.

- `expected.json` holds the hand-calculated values and the logged divergences. No value comes from the engine.
- `../fixtures/builders.ts` builds a fictional in-memory store. `../fixtures/cases.ts` holds the F02 to F05 inputs.
- `analytics.oracle.test.ts` compares every date row, the monthly and weekday sums, the streak and the peaks.

From the repository root, with Node 24 or later (the test files are TypeScript and Node strips the types):

    node --test browser/tests/oracle/analytics.oracle.test.ts
    npx --no-install tsc --noEmit -p browser/tests/oracle

Set `LOOPFOLIO_DATE_SHIFT=1` to move every input date by one day. The run must exit 1 and list the shifted rows. Clear the variable for normal runs.

The harness opens `:memory:` stores only. It reads no archive, no network and no credential. For each store it sets `WRAPPED_TIME_ZONE` and the process time zone, then restores both to their earlier values.

## Divergences between the engine and the proposed headline rules

The test freezes the engine's current output next to each proposed value. A silent engine change fails the test. No file under `src/` was changed.

| ID | Case | Engine now | Proposed | Owner of the fix |
|---|---|---|---|---|
| D1 | F02 | `mostActiveMonth` returns 2025-01 with no tie marker. Rule: earliest month wins (`reports/analytics-definition.md`). | Name Jan and Feb as tied at 5. | Headline layer (task for the story copy). It can read the tie from the 12 month rows. |
| D2 | F04 | One missing date withholds the whole year: status `unavailable`, no row, no observed sum. | 364 known dates. Observed sum 8 as a lower bound. Jan 2 unknown. | Engine or collection layer. Needs a decision. |
| D3 | F03 | One positive date still returns a most active month, day and weekday. | A scene without a headline. | Headline layer. It must apply a minimum-evidence gate. |

## Not covered here

These need later layers. Nothing here marks them verified.

- Text that names the tie (F02).
- The empty-year "choose a new year" action and the single-date scene (F03).
- The "2 of 3 checked" display and the retry action (F04). The test checks the engine counts only.
