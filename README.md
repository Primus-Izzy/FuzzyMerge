# FuzzyMerge

Join two lists in Google Sheets whose values are similar but not identical.

**Author:** [Isreal Oyarinde](https://github.com/Primus-Izzy) ·
Repository: https://github.com/Primus-Izzy/FuzzyMerge ·
Website: https://primus-izzy.github.io/FuzzyMerge/

## Features

- **Fuzzy lookup** of every value in a source column against a target column (on the same or
  another sheet). Values are compared ignoring case, accents, punctuation and extra spaces, so
  "José Álvarez" finds "Jose Alvarez".
- **Four algorithms, your choice**, because one metric does not suit names, addresses and codes
  equally: **Levenshtein** (edit distance; the default; typos in SKUs and reference codes),
  **Jaro-Winkler** (people and business names, where the start matters most), **Token set**
  (addresses and long names with varying word order) and **Token sort** (reordered words: "Smith,
  John" finds "John Smith"). A box compares two values you type with every algorithm so you can see
  which one suits your data.
- **Similarity scores** from 0 to 100% and an adjustable threshold; values below it are reported
  as "no match".
- **Manual match override**: for each source value the sidebar shows the best target and up to two
  alternatives; pick another one or "No match".
- **Results sheet** listing every source value with its match, rows, score and status (Matched,
  Rejected by you, No match), color-coded, with a summary that names the threshold and algorithm.
- **Merge** into a new sheet: choose the source and target columns to copy; optionally keep source
  rows without a match. Values keep their types (numbers, dates), codes such as `00123` stay text,
  and the merge refuses to run if the sheets changed since matching.
- **Undo**: every results or merged sheet FuzzyMerge creates has an undo point (kept in a hidden
  sheet, `__FuzzyMerge_Undo`); **Undo** deletes exactly that sheet and nothing else.
- Works on whole columns (every row below the header), up to 4 million comparisons per run (2
  million with Jaro-Winkler); a time guard returns the matches found so far with a message.

## Install

**Google Workspace Marketplace:** coming soon.

### Try it from source

**a) Without any tools**

1. Create a Google Sheets spreadsheet and open **Extensions > Apps Script**.
2. In **Project Settings**, tick **Show "appsscript.json" manifest file in editor**.
3. For each file in [`src/`](src/), create a file with the same name in the editor and paste its
   contents: the script files `Code.gs`, `Algorithms.gs` and `DataOps.gs`, the HTML file `sidebar.html` and
   replace `appsscript.json`.
4. Save, reload the spreadsheet and open **Extensions > FuzzyMerge** (the first run asks you to
   authorize the add-on).

**b) With [clasp](https://github.com/google/clasp)** (turn on the Apps Script API at
https://script.google.com/home/usersettings first)

```bash
npm install
npm run deploy -- login
npm run deploy -- setup
npm run deploy -- push
```

Then, in the Apps Script editor (`npm run deploy -- open`), choose **Deploy > Test deployments >
Install** and open the test spreadsheet.

## Usage

1. Put each list on a sheet with headers in row 1 (for example *Orders* and *Customers*).
2. Open **Extensions > FuzzyMerge > Open FuzzyMerge**.
3. **Step 1**: choose the source sheet and the column to look up, then the target sheet and the
   column to search in.
4. **Step 2**: choose the algorithm (the note under it says what it is good for), set the similarity
   threshold (70% is a good start) and click **Find Matches**. Optional: type two values and click
   **Score with every algorithm** to compare the metrics first.
5. **Step 3**: review the matches. Use the list under a value to choose another candidate or
   "No match". Click **Create Results Sheet** for a report of all matches.
6. **Step 4**: click **Setup Merge**, tick the columns to copy from each sheet, choose whether to
   keep source rows without a match, and click **Execute Merge**. The merged data goes to a new
   sheet named `FuzzyMerge_Data_<date>_<time>`.
7. **Undo**: the list at the bottom of the sidebar shows the sheets FuzzyMerge created. **Undo**
   (click twice) deletes one; **Undo last** deletes the newest; **Clear undo points** forgets the
   stored points (after asking).

**Extensions > FuzzyMerge > Help** shows a short version of these steps.

## Permissions

| Scope | Why |
|---|---|
| `https://www.googleapis.com/auth/spreadsheets.currentonly` | Read the columns you choose in the spreadsheet the add-on is used in and create the results and merged-data sheets (and the hidden undo sheet) there. No other files are accessed. |
| `https://www.googleapis.com/auth/script.container.ui` | Show the FuzzyMerge menu, sidebar and help dialog inside Google Sheets. |

## Privacy

FuzzyMerge runs entirely inside your Google account. It reads only the spreadsheet you use it in,
writes only the new results and merged-data sheets, and keeps the names of those sheets in a hidden
sheet (`__FuzzyMerge_Undo`) so they can be undone. It makes no external network calls and the
sidebar requests nothing from other websites. No data leaves Google.

## Development

```bash
npm install
npm test          # static checks, runtime smoke tests and unit tests (node:test)
npm run test:ui   # renders the sidebar in headless Chromium and runs the workflow (needs: npx playwright install chromium)
npm run check     # readable static-check report
```

- `src/`: the add-on: `Code.gs` (menu, matching, results and merge), `Algorithms.gs` (the four
  metrics and the comparison box), `DataOps.gs` (the confirmation and undo layer), `sidebar.html`,
  `appsscript.json`
- `test/`: unit tests (`fuzzymerge.test.mjs`) plus the shared static and smoke tests
- `test-ui/`: browser tests of the sidebar, including `fuzzymerge-flows.test.mjs`
- `tools/`: mock Apps Script runtime, static checker, browser harness and the clasp deploy helper
- `specs/`: the original design documents

See [TESTING.md](TESTING.md) for the test report and [CHANGELOG.md](CHANGELOG.md) for changes.

## Contributing

Issues and pull requests are welcome on
[GitHub](https://github.com/Primus-Izzy/FuzzyMerge/issues). Please run `npm test` and
`npm run test:ui` before opening a pull request.

## License

[MIT](LICENSE)
