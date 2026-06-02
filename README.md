# Change Audit Log Analyzer

A free, client-side tool for analyzing SAP SuccessFactors Change Audit Report CSV files. Upload your CSVs and instantly get interactive dashboards showing who changed what, when, and how — all without sending any data to a server.

## Quick Start

1. Download or clone this repository
2. Open `index.html` in your browser

Or serve locally with any static file server:

```bash
# Python
python -m http.server 8000

# Node.js
npx serve .
```

Then open `http://localhost:8000` in your browser.

## Features

### Upload
- Drag & drop or browse for CSV files
- Supports up to 5 files (50 MB each) per session
- Handles UTF-8 BOM, multiline quoted fields, and all SF report types

### Dashboard
- **Summary cards**: total changes, unique subjects, unique changers, time span
- **Operations breakdown**: visual bar showing Insert/Update/Delete/Correct/EDU distribution
- **Charts**: changes over time (bar chart) and module breakdown (horizontal bar chart)
- **Top changers**: click any changer to filter the entire dashboard by their changes
- **Top changed fields**: most frequently modified fields with most common operation
- **Subjects table**: searchable, sortable, paginated list of all affected subjects — click to drill down
- **Configuration changes**: grouped by module and functional area (for entries without a specific subject)

### Timeline Drill-Down
- Per-subject or per-config-area chronological timeline
- Filter by module, operation type, or field name
- Expand/collapse change groups to see old → new values
- **Export CSV**: download filtered timeline as a CSV file
- **Copy summary**: copy subject/area summary to clipboard

## Supported CSV Format

This tool parses SAP SuccessFactors Change Audit Report CSVs with:

- **Data columns** (matched by header name, so both the 31-column and 33-column exports work): Changed By (first/last/username), Proxy, Provisioning User, Subject User, Module, Functional Area, Functional Sub Area, Contexts 1-5, optional Business Key + Correlation ID, Field Name, Old Value, New Value, Operation, Timestamp, Effective Start Date, Effective Sequence
- **Report types**: `CAL-*` (Change Audit Log), `RBP_ROLE_CHANGE_REPORT`, `OTHER_CONFIGURATION_CHANGES_AUDIT_REPORT`
- **Operation codes**: U (Update), I (Insert), D (Delete), COR (Correct), EDU (Edit/Update effective-dated)

To export a Change Audit Report from SuccessFactors:
1. Go to **Admin Center** → **Change Audit Log** (or use the relevant report)
2. Set your filters (date range, modules, etc.)
3. Click **Export** → **CSV**
4. Upload the downloaded file to this tool

## Privacy

**All data stays in your browser.** CSV files are read and parsed entirely client-side using JavaScript. No data is uploaded to any server. The tool uses CDN-hosted libraries (Tailwind CSS, PapaParse, Chart.js) which are loaded once; your CSV data is never transmitted.

## Deploy to GitHub Pages

1. Create a new GitHub repository (e.g., `sf-audit-analyzer`)
2. Copy the contents of this folder into the repository root:
   ```bash
   git init
   git add .
   git commit -m "Initial commit"
   git branch -M main
   git remote add origin https://github.com/<your-username>/<repo-name>.git
   git push -u origin main
   ```
3. Go to your repository on GitHub → **Settings** → **Pages**
4. Under **Source**, select **Deploy from a branch**
5. Select branch `main` and folder `/ (root)`, then click **Save**
6. Wait about a minute — your tool will be available at:
   ```
   https://<your-username>.github.io/<repo-name>/
   ```

## Browser Compatibility

Works in all modern browsers: Chrome, Firefox, Safari, Edge (latest versions).

## Credits

- [PapaParse](https://www.papaparse.com/) — CSV parsing
- [Chart.js](https://www.chartjs.org/) — Charts
- [Tailwind CSS](https://tailwindcss.com/) — Styling

## License

Released under the [MIT License](LICENSE).

## Disclaimer

This is an independent, unofficial tool. It is **not affiliated with, endorsed by, or sponsored by SAP SE**. "SAP" and "SuccessFactors" are trademarks or registered trademarks of SAP SE in Germany and other countries. All product and company names are used for identification purposes only.
