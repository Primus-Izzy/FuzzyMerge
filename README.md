# FuzzyMerge

**Author:** [Isreal Oyarinde](https://github.com/Primus-Izzy)

## 1. Summary

FuzzyMerge is a Google Sheets add-on that allows you to perform fuzzy lookups and merges between two datasets. It is designed to help you join tables of data where the keys are not an exact match (e.g., joining a list of customers by name, where there may be slight variations in spelling). The add-on provides a user-friendly interface for selecting the columns to join on, adjusting the similarity threshold, and previewing the results before merging.

## 2. Core Features

*   **Fuzzy Lookup:**
    *   Perform a fuzzy lookup between two columns of data.
    *   Uses a fuzzy matching algorithm (e.g., Levenshtein distance) to find the best match for each value.
*   **Similarity Scoring:**
    *   Adjust the similarity threshold to control how closely the values must match.
    *   See the similarity score for each match.
*   **Manual Match Override:**
    *   Manually override the suggested match if it is incorrect.
*   **Merge Outputs:**
    *   Merge the two datasets based on the fuzzy matches.
    *   Choose which columns to include in the merged output.

## 3. Technical Stack

*   **Backend:** Google Apps Script.
*   **Frontend:** A sidebar built with HTML Service for the user interface.
*   **Fuzzy Matching Library:** A client-side JavaScript fuzzy matching library, such as Fuse.js or Fuzzyset.js, will be used to perform the fuzzy lookups.

## 4. Implementation Roadmap

### Phase 1: Core Fuzzy Lookup (MVP)
*   Implement the core fuzzy lookup functionality.
*   Create a simple sidebar UI for selecting the two columns to compare.
*   Display the results in a new sheet.

### Phase 2: Similarity Scoring and Threshold
*   Add the ability to adjust the similarity threshold.
*   Show the similarity score for each match.

### Phase 3: Manual Match Override
*   Implement the manual match override feature.

### Phase 4: Merge Outputs
*   Add the ability to merge the two datasets based on the fuzzy matches.

## 5. Market and Competition

*   **Target Audience:** Data analysts, business users, and anyone who needs to join messy datasets.
*   **Key Competitors:** This functionality is available in some advanced data preparation tools, such as Power Query in Excel. However, there is a lack of simple, focused solutions for Google Sheets.
*   **Competitive Advantage:**
    *   **Deep Integration with Google Sheets:** The entire workflow is contained within Google Sheets.
    *   **User-Friendly:** A simple and intuitive interface for performing fuzzy lookups.
    *   **Cost-Effective:** A free or low-cost alternative to paid data preparation tools.

## 6. Go-To-Market Strategy

*   **Positioning:** "The easiest way to join messy data in Google Sheets."
*   **Distribution:** Publish on the Google Workspace Marketplace.
*   **Content:** Create tutorials on how to use FuzzyMerge for common data cleaning and preparation tasks.

## 7. Technical Feasibility and Quotas

*   The application is technically feasible using Google Apps Script and client-side JavaScript libraries.
*   **Quotas to consider:**
    *   **Script runtime:** Fuzzy matching can be computationally expensive, so the script may time out on very large datasets.
*   **Important Considerations:**
    *   The add-on will need to bundle a fuzzy matching library, which will increase the size of the script project.
    *   The user interface should be designed to be as clear and simple as possible.
