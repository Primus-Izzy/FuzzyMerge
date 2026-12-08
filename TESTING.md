# FuzzyMerge test report

Version 1.1.0, tested 2026-12-08. The code is the owner's August 2026 version (four algorithms,
comparison box, confirmation and undo) with the fixes and features of the January review added.
Line numbers in the bug lists refer to the original 1.0.0 code (`src/Code.gs` and
`src/sidebar.html` as imported) or, where marked "owner", to the owner's files.

## How it was tested

| Suite | Command | Result |
|---|---|---|
| Static checks (syntax, sidebar/server wiring, menu handlers, Apps Script API typecheck, manifest scopes, XSS heuristics) | `npm test`, `npm run check` | 0 errors, 0 warnings |
| Runtime smoke tests (loads, menu in every auth mode, every menu item runs on a sample sheet) | `npm test` | pass |
| Unit tests (`test/fuzzymerge.test.mjs`, mock Apps Script runtime) | `npm test` | 22 tests, all pass |
| Browser tests (`test-ui/ui.test.mjs` clicks every button of the sidebar on sample data; `test-ui/fuzzymerge-flows.test.mjs` runs the whole workflow at 300 px) | `npm run test:ui` | 4 tests, all pass |
| The owner's checkers on the final `src/` | `node <checker>.js <root> FuzzyMerge` | see "The owner's checkers" |

`npm test`: 32 tests, 32 pass, 0 fail. `npm run test:ui`: 4 tests, 4 pass, 0 fail.

Matching speed (1,000 x 1,000 values shaped like "First Last 1234", 1 million comparisons, 70%
threshold, in Node; Apps Script is slower): Levenshtein 6.8 s, Token sort 6.9 s, Token set 0.8 s,
Jaro-Winkler 15.6 s. This is why Jaro-Winkler is limited to 2 million comparisons per run and the
others to 4 million, and why a time guard stops matching after 4.5 minutes and reports how many
source values were processed.

### Unit tests (`test/fuzzymerge.test.mjs`)

1. Similarity is the Levenshtein ratio of the two values (kitten/sitting 57%, Jon Smith/John Smith
   90%, ACME Corp./Acme Corporation 56%), case-insensitive, 0 for empty or punctuation-only values.
2. Every algorithm ignores case, accents, punctuation and extra spaces, in any script (Latin with
   accents, Cyrillic, Chinese).
3. The four algorithms score known pairs as their definitions say: the textbook Jaro-Winkler values
   (MARTHA/MARHTA 96, DWAYNE/DUANE 84), token set and token sort ignore word order while
   Levenshtein punishes it ("Smith, John" and "John Smith": 0, 53, 100, 100), an extra word costs
   token set and token sort differently; an unknown algorithm is refused.
4. The algorithm list (with what each is good for, Levenshtein the default) and the comparison box
   (all four scores, the normalised texts, an error for empty values).
5. The chosen algorithm decides what matches (four runs on the same lists); an unknown one is
   refused; the default is Levenshtein.
6. Skipping hopeless pairs never changes a result: 70 generated values compared pairwise with and
   without a threshold, for every algorithm and five thresholds, give the same scores (a pair
   skipped must score below the threshold, a pair kept must have its exact score).
7. Matching returns the best target per source value as plain data, marks values without a match,
   and lists equal-score alternatives in row order.
8. Every target row is compared (a match at row 702 is found; the original stopped at row 501).
9. The threshold is inclusive at its boundary, 0 works, and invalid thresholds give an error.
10. Exact duplicates in the target are offered as up to three candidates.
11. Same column twice, a missing sheet, a header-only column and an invalid column give friendly
    errors; headers are read from row 1.
12. More than 4 million comparisons (2 million with Jaro-Winkler) are refused with an explanation
    instead of timing out.
13. The results sheet lists every value with status (including a rejected suggestion), numeric
    percentage scores, colors and a summary, and never writes source text as a formula.
14. Results sheets get unique names stamped in the spreadsheet's time zone; no matches gives an
    error.
15. The merge copies the chosen columns with their original types (numbers, dates), keeps or drops
    unmatched rows as chosen, and validates the column choice.
16. The merge refuses to run, without leaving an empty sheet, when the sheets changed after
    matching.
17. The menu (also in AuthMode.NONE) offers the sidebar and a help dialog with the real steps.
18. The sheet list includes every sheet.
19. Codes with leading zeros, `2024-01-05`, `TRUE` and `=A1` stay text in the results and the merge
    (and no formula is created), and the results name the algorithm.
20. Results and merged sheets can be undone one by one and with Undo last (only the chosen sheet is
    removed, the message names it, local times are shown); the hidden undo sheet is not offered as
    data and cannot be matched; an unknown undo point is refused.
21. A merge whose write fails (simulated "Service Spreadsheets timed out") leaves no half-filled
    sheet behind.
22. Clear undo points asks first (NO keeps them, YES clears them) and leaves the sheets alone.

### Browser flow tests (`test-ui/fuzzymerge-flows.test.mjs`, 300 px wide)

1. The whole workflow with HTML in the data (`<img onerror=...>` as a client name runs nothing and
   is shown as text): the hidden undo sheet is not offered; the four algorithms and the note under
   the picker; nothing chosen gives a message; the comparison box (empty values, then the four
   scores and the normalised texts); the same column twice is refused; matching with Token sort
   (summary with the algorithm, 5 values, 4 matched); overriding one value with its alternative and
   rejecting another updates the summary; Create Results Sheet (statuses, the algorithm in the
   summary, an entry in the undo list); Setup Merge and Execute Merge (columns, "3 matched rows, 2
   without a match"); Undo needs a second click and deletes only the newest sheet, the chosen
   sheets stay selected; Undo last.
2. A second click while matching runs is impossible (the button is disabled and says "Finding
   matches..."); a sheet deleted behind the sidebar's back is explained by the server.

## Our January bugs checked against the owner's version

22 bugs were recorded in the January review. Against the owner's version: **5 were already fixed,
3 partly, 14 were still present**; all are fixed here.

| # | Original location | Symptom | In the owner's version | Fix here |
|---|---|---|---|---|
| 1 | Code.gs:105, 139-140 | The 500-result limit was used as a row limit for both sheets, so only the first 500 data rows of each list were compared, silently. | present (owner `Code.gs`: `maxResults = 500` passed to `getColumnData`) | Whole columns are read; a comparison limit with a clear message protects against timeouts. |
| 2 | Code.gs:114 | Values were read with `getValues().toString()`: dates compared as "Mon Jan 15 2024 00:00:00 GMT...", the number 0 dropped as empty. | present (owner `getColumnData`) | Values are compared as displayed. |
| 3 | Code.gs:202-242 | Only case was ignored: "José"/"Jose" scored 75%, "Smith, John"/"John Smith" 9%, punctuation and double spaces counted. | partly: punctuation and spacing are normalised and Token set / Token sort handle word order (design); accents are not folded | Accents folded in the shared normaliser; word order stays the job of the two token algorithms (owner's design). |
| 4 | Code.gs:148-166, 211-236 | A full Levenshtein matrix for every pair, no exact-match shortcut, pruning or time guard. | partly: two-row Levenshtein (owner `Algorithms.gs`), but every pair re-normalised both texts and there is no shortcut, pruning or time guard | Values prepared once, exact matches by lookup, safe pruning for Levenshtein, Token sort and Jaro-Winkler, time guard with partial results. |
| 5 | Code.gs:250, 352 | Sheet names were stamped in the script's time zone (UTC). | fixed (`userTimeZone_`) | kept the spreadsheet's time zone (`userTimeZone_` is not needed: there is always a spreadsheet). |
| 6 | Code.gs:254-257 | Creating results twice in the same second deleted the previous results sheet. | partly: a confirmation before replacing (`dataOpsConfirmDestructive_`) | Unique sheet names, nothing is ever replaced. |
| 7 | Code.gs:282, 378 | Scores were written as text ("85%"). | present | Numbers with a percent format. |
| 8 | Code.gs:290-301 | One `setBackground` call per row. | fixed (batched `setBackgrounds`) | kept. |
| 9 | Code.gs:277-286, 381-389 | Text such as "=SUM(A1)" from the data was written back as a formula. | present | Text is written as text (also codes such as `00123`, dates and TRUE, see N1). |
| 10 | Code.gs:382, 388 | The merge read every cell with its own `getValue()` call. | fixed (`readSheetValues_`) | kept (one read per sheet). |
| 11 | Code.gs:354, 363 | The merge sheet was created before validation, so an error left an empty sheet (TypeError on `sourceHeaders[colIndex].name`). | present (owner `executeMerge` inserts the sheet first) | Validation first; the sheet is created last and removed if writing fails. |
| 12 | Code.gs:375 | Source rows without a match were always dropped from the merge. | present | Option to keep them. |
| 13 | Code.gs:334-416 | The merge trusted row numbers from the sidebar; after sorting or editing it merged the wrong rows silently. | present | Matched rows are verified; the user is asked to match again. |
| 14 | Code.gs:68-90, 96-122 | A missing sheet or bad column gave empty results silently. | present (`catch` returns `[]`) | Friendly errors. |
| 15 | Code.gs:18 | `createAddonMenu('FuzzyMerge')` passed an argument the API does not take. | fixed | kept. |
| 16 | sidebar.html (README) | The README promised "Manual Match Override", but matches could not be changed. | present | Pick another candidate or "No match" for any value. |
| 17 | sidebar.html:437-439, 518, 566, 578 | Source and target values, column names, sheet names and errors were inserted with `innerHTML` unescaped. | fixed (`escapeHtml`) | kept; sheet and column names are also escaped in the new algorithm and undo lists. |
| 18 | sidebar.html:584 | Errors without a pending loading message fell back to `alert()`. | present (owner `showError` fallback) | Inline messages in each step. |
| 19 | sidebar.html:427 | The preview showed only the first 50 values. | present | Up to 2,000 values with override controls. |
| 20 | sidebar.html:553 | Only accepted matches were sent to the merge. | present | All matches are sent; the merge option decides. |
| 21 | sidebar.html:52-59, 165-176 | Checkboxes inherited `width: 100%`, so each label sat below its checkbox. | present | Checkboxes sized normally, inline with labels. |
| 22 | sidebar.html | Buttons stayed active while a request ran (double runs). | present | Disabled while busy. |

## New bugs found in the owner's version

| # | Where (owner's file) | Symptom | Fix |
|---|---|---|---|
| N1 | `Code.gs` `createResultsSheet`, `executeMerge` (`setValues` of strings) | Codes and dates stored as text were converted when written: a SKU `00123` became 123, `2024-01-05` a date, `TRUE` a boolean (a FuzzyMerge user's keys are exactly this kind of value). | `safeCell_` writes text that Sheets would convert with a leading apostrophe. |
| N2 | `sidebar.html` `fmOnError` | Failures of the algorithm list and of the comparison box were written into the Undo area. | Each error appears next to what failed. |
| N3 | `sidebar.html` `fmUndoOne`, `fmUndoLast` | One click deleted a results or merged sheet, including anything the user had added to it. | Two clicks; the message names the sheet removed. |
| N4 | `DataOps.gs` `undoSnapshot` | Undoing a created sheet reported "Restored 0 cell value(s) across 1 sheet(s)". | "Removed the sheet(s) the operation had created: <name>." |
| N5 | `Code.gs` `getSheets` | The hidden `__FuzzyMerge_Undo` sheet was offered as a sheet to match. | Hidden from the lists and refused by the server. |
| N6 | `Algorithms.gs` `fuzzyScore_` | Both texts were normalised again for every pair, which is wasted work on large lists (a 1,000 x 1,000 match normalises 2 million texts instead of 2,000). | Values are prepared once (`fuzzyPrepare_`). |
| N7 | `sidebar.html`, `appsscript.json` | `setWidth(400)` (Sheets sidebars are 300 px), `Africa/Lagos` as the manifest time zone. | No width; `Etc/UTC`. |
| N8 | `Code.gs` `executeMerge` | A write failure after the new sheet was created left a half-filled sheet and an undo point for it. | The sheet is removed. |
| N9 | `DataOps.gs` `getUndoHistory` | Undo times were shown in UTC. | Local time of the spreadsheet (`createdText`). |

## Features ported / kept

From the January review: whole-column matching with a comparison limit and time guard, display
values, accent folding, exact-match lookup, up to three candidates and manual override, "Rejected"
status, keep-unmatched merge option, row verification before merging, unique result names, percent
scores, up to 2,000 values in the review list, inline messages, disabled buttons. From the owner's
version (kept and wired into the above): the four algorithms and `getMatchAlgorithms`, the
comparison box (`compareAlgorithms`), `DataOps.gs` with undo points for the results and merged
sheets, the Undo list and Undo last, batched colors and reads, escaping.

Changed behaviour: the January default ignored word order (best of plain and word-sorted
Levenshtein); the default is now plain Levenshtein as the owner decided, and word order is handled
by Token sort and Token set. Tests that relied on the old default now choose Token sort.

## The owner's checkers

Run on the final `src/` (scratch layout; `root` and `root Project`):

- `wiring`, `smoke`, `ux`, `xss`, `honesty`, `scopes`, `apisig`, `run`, `injection`, `stub`, `tz`,
  `addon`, `silent`: no findings. `callgraph` first reported `Int32Array()` as undefined (a JavaScript built-in that
  exists in Apps Script's V8); the character counts now use a plain array, which is clean.
- `dead` lists `calculateSimilarity` (the owner's public scoring function, used by the unit tests
  but not by the sidebar, which scores whole lists), `getScopeOptions`, `describeScope`,
  `dataOpsReadTargets_` and `dataOpsCellAddress_` (the owner's shared DataOps library, not used by
  FuzzyMerge). They were kept.
- `formula`, `crud`, `idtest`, `undo`, `finance`, `logic`, `locale`, `blast`, `preview`: found nothing
  they could exercise (the add-on has no setup, no ID generator and writes only new sheets); undo
  is covered by unit tests 20 to 22 and the flow test.
- Where they differ from ours: none.

## Known limitations

- Row 1 of each sheet must hold the headers; values are compared as they are displayed.
- Each source value is matched on its own, so several source values can match the same target row.
- Scores depend on the algorithm: with Levenshtein abbreviations score low ("ACME Corp." vs "Acme
  Corporation" is 56%) and reordered words score 0, so try Jaro-Winkler, Token set or Token sort
  and lower the threshold for such data, and review the candidates.
- One run compares at most 4 million value pairs (2 million with Jaro-Winkler); matching stops
  after 4.5 minutes and reports how many source values were processed.
- Up to three candidates per value are kept; the review list shows the first 2,000 values (all of
  them go to the results sheet and the merge with their best match).
- The merge needs the matched rows to be unchanged; after editing the sheets, click Find Matches
  again.
- Undo deletes the sheet that was created, including anything added to it afterwards.
- Text that looks like a number, date or formula is written with a leading apostrophe; Sheets
  hides it and keeps the cell as text, and it shows in the formula bar when you edit the cell.

## Mock runtime differences found (worked around in the tests)

- The mock stops each server call after 20 seconds, much earlier than Apps Script's 6 minutes; the
  speed of large matches was therefore measured separately (above) rather than in the unit tests.
- The shared sample spreadsheet has one sheet, so the matching and merge scenarios use their own
  two-sheet fixtures.
- The mock does not hide sheets in its sheet-tab strip, so the hidden `__FuzzyMerge_Undo` sheet
  appears in the generated Marketplace screenshot; in Google Sheets it is hidden. It also does not
  show percent formats, so the screenshot shows 0.9 where Sheets shows 90%.
- `SpreadsheetApp.getActiveSpreadsheet().insertSheet` is wrapped in the failure test to make a
  write fail; the mock has no way to inject service errors.

## Manual checklist (real Google Sheets)

1. Install a test deployment; Extensions > FuzzyMerge appears, also before authorizing; Help shows
   the steps, the algorithms and Undo.
2. Create *Orders* (Client, Amount) and *Customers* (Name, City, Since) with variants such as
   "Jon Smith" / "John Smith", "Smith, John", "José Álvarez" / "Jose Alvarez", and put a match below
   row 600 of Customers. Add a code column with `'00123` (text).
3. Find Matches at 70% with Levenshtein, then with Token sort: "Smith, John" matches only with the
   token algorithms; the row-600+ match is found. (WAVES.md: match a few hundred rows against a
   few hundred.)
4. Type two values in the comparison box and check the four scores.
5. Change one suggestion to its alternative and another to "No match"; the summary updates.
6. Create Results Sheet: statuses, percentage scores, colors and summary (threshold and algorithm)
   are right; the sheet name uses your local date and time; `00123` keeps its zeros.
7. Setup Merge with Amount, City and Since, keeping unmatched rows: Since stays a date, unmatched
   rows have empty target columns.
8. Sort the Orders sheet and click Execute Merge again: you are asked to find matches again.
9. Undo: the list shows the created sheets with your local time; Undo (two clicks) deletes only the
   chosen sheet; Undo last; Clear undo points asks first. `__FuzzyMerge_Undo` is hidden and is not
   offered as a sheet.
10. Try 2,000 x 2,000 values: the request is refused with an explanation instead of timing out; with
    Jaro-Winkler the limit is 2 million comparisons.
11. Open the sidebar and check that nothing scrolls sideways at 300 px.
