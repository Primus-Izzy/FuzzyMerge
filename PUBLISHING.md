# Publishing FuzzyMerge on the Google Workspace Marketplace

This guide takes FuzzyMerge from this repository to a public listing on the
[Google Workspace Marketplace](https://workspace.google.com/marketplace). Steps 1 to 3 are done once
per Google account; the rest once per add-on. Google's reference:
[Publish an add-on](https://developers.google.com/workspace/add-ons/how-tos/publish-add-on-overview),
[Configure the Marketplace SDK](https://developers.google.com/workspace/marketplace/enable-configure-sdk),
[Create a store listing](https://developers.google.com/workspace/marketplace/create-listing).

**OAuth verification needed:** yes, sensitive-scope verification (free; Google asks for a demo video and it typically takes up to about 10 days).
Check the classification Google shows for each scope on the consent screen's Data Access page; it is authoritative.

## 1. Prepare your computer (once)

1. Install [Node.js](https://nodejs.org) 22 or later and [Git](https://git-scm.com).
2. Turn on the Apps Script API for your Google account: <https://script.google.com/home/usersettings>.
3. In this folder: `npm install`, then `npm run deploy -- login` (opens a browser to sign in).

## 2. Website and domain (once for all add-ons)

The listing needs a homepage, privacy policy, terms of service and support URL. They are already
written for FuzzyMerge and served by GitHub Pages:

| Page | URL |
|---|---|
| Homepage | https://primus-izzy.github.io/FuzzyMerge/ |
| Privacy policy | https://primus-izzy.github.io/FuzzyMerge/privacy.html |
| Terms of service | https://primus-izzy.github.io/FuzzyMerge/terms.html |
| Support | https://github.com/Primus-Izzy/FuzzyMerge/issues |

They are published from the `Primus-Izzy.github.io` repository (Settings > Pages > Deploy from
branch `main`, folder `/`). For the OAuth consent screen, Google must see that you own the domain:
in [Google Search Console](https://search.google.com/search-console) add the URL-prefix property
`https://primus-izzy.github.io/`, choose *HTML file* verification, and put the downloaded file in `publish/site-extra/` of
the GSheet-Addons repository (the website is rebuilt from that repository each time it is published,
so a file committed straight to `Primus-Izzy.github.io` would be removed). Once the website has been
published again with the file, press Verify. One verification covers all add-ons.

## 3. Create the Apps Script project

```bash
npm run deploy -- setup
npm run deploy -- push
```

`setup` creates a standalone Apps Script project called "FuzzyMerge" and writes `.clasp.json`
(keep it; it is ignored by git). To try the add-on before publishing: `npm run deploy -- open`, then
in the Apps Script editor **Deploy > Test deployments > Install**, open any spreadsheet and use
**Extensions > FuzzyMerge**.

## 4. Google Cloud project

1. In the [Google Cloud console](https://console.cloud.google.com/projectcreate) create a project
   named `fuzzymerge`. Note its **project number** (Dashboard).
   Publishing needs this *standard* project; the default one Apps Script creates cannot be used.
2. In the Apps Script editor: **Project Settings > Google Cloud Platform (GCP) Project > Change
   project**, paste the project number, and confirm.

## 5. OAuth consent screen (Google Auth Platform)

In the Cloud console open **Google Auth Platform** (formerly *OAuth consent screen*):

- **Branding**: App name `FuzzyMerge` (50 characters max, must not contain "Google"); user support
  email; app logo `docs/assets/logo-120.png`; app homepage, privacy policy and terms links from the
  table above; authorized domain `primus-izzy.github.io`; developer contact email.
- **Audience**: User type **External**, then **Publish app** so the status is *In production* (an app
  left in *Testing* or set to *Internal* is a common rejection reason).
- **Data access**: add exactly these scopes (the same list as `src/appsscript.json`):

| Scope | What users see | Justification to paste |
|---|---|---|
| `https://www.googleapis.com/auth/script.container.ui` | Display and run third-party web content in prompts and sidebars inside Google applications | Shows the FuzzyMerge menu, sidebar and help dialog inside Google Sheets. |
| `https://www.googleapis.com/auth/spreadsheets.currentonly` | View and manage the spreadsheet you use the add-on in | Reads the columns you choose in the spreadsheet the add-on is used in and creates the results and merged-data sheets, and a hidden undo sheet, there. No other files are accessed. |

- **Verification**: submit the app for verification. Record a short screen video (unlisted YouTube
  link) that shows installing FuzzyMerge, the consent screen with the scopes above, and each feature
  that uses them.
  You can configure the Marketplace listing while verification is pending, but cannot publish until
  it is approved.

## 6. Google Workspace Marketplace SDK

1. **APIs & Services > Library**: enable **Google Workspace Marketplace SDK**.
2. Create a version to publish:
   ```bash
   npm run deploy -- release "FuzzyMerge 1.1.0"
   ```
   It prints the **Script ID** and **version number**.
3. Marketplace SDK > **App Configuration**:
   - App visibility: **Public**. This choice is permanent.
   - Installation settings: Individual + Admin install.
   - App integration: **Google Workspace add-on > Editor add-on > Sheets add-on**: enter the Script
     ID and the version number.
   - OAuth scopes: the same scopes as in step 5.
   - Developer information: name, website `https://primus-izzy.github.io/FuzzyMerge/`, email.
4. Marketplace SDK > **Store Listing**:

| Field | Value |
|---|---|
| App name | FuzzyMerge |
| Short description (200 characters max) | Fuzzy lookup between two columns with four algorithms, scores, manual review, a results report, a merge into a new sheet and undo. |
| Detailed description | the `description` text in `marketplace.json` (copy below) |
| Category | Utilities |
| Application icon 128x128 | `docs/assets/icon-128.png` |
| Application icon 32x32 | `docs/assets/icon-32.png` |
| Card banner 220x140 | `docs/assets/banner-220x140.png` |
| Screenshots (1280x800) | `docs/assets/screenshot-1.png`; add real screenshots from your own spreadsheets too |
| Terms of service URL | https://primus-izzy.github.io/FuzzyMerge/terms.html |
| Privacy policy URL | https://primus-izzy.github.io/FuzzyMerge/privacy.html |
| Support URL | https://github.com/Primus-Izzy/FuzzyMerge/issues |

Detailed description to paste:

```text
FuzzyMerge joins two lists whose key values are similar but not identical, such as customer names typed differently in an order list and a customer list. Choose a source column and a target column, an algorithm and a similarity threshold, and FuzzyMerge finds the best match for every source value.

Four algorithms are offered because one metric does not suit names, addresses and codes equally: Levenshtein edit distance for typos in SKUs and reference codes, Jaro-Winkler for people and business names, Token set for addresses and long names with varying word order, and Token sort for reordered words such as "Smith, John" and "John Smith". A box scores two values you type with every algorithm. Case, accents, punctuation and extra spaces are always ignored, and every row of both lists is compared.

Review the suggestions before using them: for each value you see the best match and up to two alternatives, and you can pick another one or reject the suggestion. Create a color-coded results sheet with the match, rows, score and status of every value.

Merge the two lists into a new sheet with the columns you choose from each side, optionally keeping the rows that have no match. Numbers and dates keep their types, codes such as 00123 stay text, and FuzzyMerge refuses to merge if the sheets changed after matching. Every sheet FuzzyMerge creates can be undone. Everything runs inside your Google account.

Features:
- Fuzzy lookup of every value in a source column against a target column
- Four algorithms: Levenshtein, Jaro-Winkler, Token set and Token sort, each with a note on what it suits
- A comparison box that scores two values you type with every algorithm
- Ignores case, accents, punctuation and extra spaces
- Similarity scores from 0 to 100% with an adjustable threshold
- Manual review: pick another candidate or reject any suggestion
- Color-coded results sheet with a summary naming the threshold and algorithm
- Merge of the chosen columns into a new sheet, optionally keeping unmatched rows
- Undo for every results or merged sheet that FuzzyMerge creates
- Compares every row, with clear messages for very large lists

How to use:
1. Put each list on a sheet with headers in row 1.
2. Open Extensions > FuzzyMerge > Open FuzzyMerge.
3. Choose the source sheet and column, then the target sheet and column.
4. Choose the algorithm, set the similarity threshold and click Find Matches. Optionally score two values with every algorithm first.
5. Review the matches and change or reject any suggestion.
6. Click Create Results Sheet, or Setup Merge, pick the columns and click Execute Merge.
7. Use the Undo list at the bottom of the sidebar to delete a sheet FuzzyMerge created.

FuzzyMerge is free and open source: https://github.com/Primus-Izzy/FuzzyMerge
```

5. Press **Publish**. Google reviews the listing (and the OAuth verification if needed) and emails
   you the result.

## 7. Releasing updates

```bash
npm test && npm run test:ui
npm run deploy -- release "What changed"
```

Then change the version number on the Marketplace SDK **App Configuration** page and save. Do not
create a new *deployment* for updates; editor add-ons are published by version number.
