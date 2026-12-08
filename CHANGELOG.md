# Changelog

## 1.1.0 - 2026-12-08

This version is built on the owner's August 2026 version of FuzzyMerge (four algorithms, the
comparison box, confirmation and undo, batched writes) and adds the fixes and features of the
independent review of the January 1.0.0 code.

### Fixed

- Matching compares every row of both lists; it used to stop silently after the first 500 data
  rows of each sheet (and the summary reported that count as the total), so matches further down
  the target list were never found.
- Values are compared as they are displayed: dates were compared as "Mon Jan 15 2024 00:00:00
  GMT..." and the number 0 was dropped as empty.
- Accents are ignored by every algorithm ("José" and "Jose" scored 75% with Levenshtein), and
  text is normalised once per value instead of once per pair of values.
- Large lists no longer time out: exact matches are found by lookup, hopeless pairs are skipped
  without changing any result, and a time guard returns the matches found so far with a message;
  more than 4 million comparisons (2 million with Jaro-Winkler) are refused with an explanation.
- The merge validates the chosen columns before creating its sheet (a removed column left an empty
  sheet and a TypeError), refuses to merge rows that changed after matching, and removes the new
  sheet if writing it fails half way.
- A missing sheet, an empty column or the same column twice now say so; before, the matching
  returned empty results silently.
- Scores are written as numbers with a percent format instead of text ("85%").
- Text from the data is written as text: "=SUM(A1)" no longer becomes a formula, and codes such as
  `00123`, dates and TRUE no longer turn into numbers, dates and booleans in the results and the
  merged sheet.
- Results and merged sheets get unique names stamped in the spreadsheet's time zone: a second run
  in the same second replaced the previous results sheet (the owner's version asked before
  deleting it).
- The sidebar shows errors inline instead of in a browser alert, disables its buttons while a
  request runs, shows up to 2,000 values instead of 50, sends every match to the merge (not only
  the accepted ones), and shows the merge checkboxes next to their labels.
- The comparison box and algorithm list reported their errors in the Undo area; errors now appear
  next to what failed.
- Undo deleted a created sheet with one click and said "Restored 0 cell value(s) across 1
  sheet(s)"; it now needs a second click and says which sheet was removed. The list shows local
  times.
- The hidden undo sheet was offered as a sheet to match; it is no longer listed.
- The README promised "Manual Match Override" that did not exist; it now does.
- The manifest time zone is `Etc/UTC` (it was `Africa/Lagos`) and the sidebar no longer requests a
  width (Sheets sidebars are always 300 px).

### Added

- (from the owner's version, kept) Four algorithms - Levenshtein (default), Jaro-Winkler, Token set
  and Token sort - with a note on what each is good for, a box that scores two typed values with
  every algorithm, undo points for results and merged sheets (hidden `__FuzzyMerge_Undo` sheet),
  the Undo list and Undo last.
- Manual match override: up to three candidates per value and "No match" to reject a suggestion;
  the summary and outputs follow your choices; "Rejected" status in the results sheet.
- "Also include source rows without a match" option for the merge.
- The results summary names the algorithm and the threshold used.
- **Clear undo points** (after confirmation).
- Clear messages for missing sheets, empty columns, identical columns and too-large comparisons.

### Changed

- Matching reads display values and whole columns; the review list holds up to 2,000 values.
- The Levenshtein default compares the text as typed, as in the owner's version; use Token sort or
  Token set for reordered words ("Smith, John" and "John Smith"). The January review had made the
  default ignore word order; that is now the job of the two token algorithms.
- The help dialog describes the actual workflow, the algorithms and undo.

### Removed

- Nothing of the owner's. `userTimeZone_` (a fallback to the script's time zone when there is no
  spreadsheet) is gone because the add-on always runs in a spreadsheet; the replace-an-existing-
  results-sheet confirmation is gone because names are unique and nothing is ever replaced.

## 1.0.0

- Original release.
