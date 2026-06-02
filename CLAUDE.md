# Change Audit Log Analyzer (Standalone) — Claude Code Instructions

## Project Overview

Standalone, static HTML/JS/CSS tool that parses SAP SuccessFactors Change Audit Report CSVs entirely client-side and displays interactive analysis dashboards. No backend, no build step, no framework. Designed for GitHub Pages hosting.

## Tech Stack

- Vanilla JavaScript (ES2020+, no modules — loaded via `<script>` tags)
- Tailwind CSS via Play CDN (`https://cdn.tailwindcss.com`)
- PapaParse 5.x via CDN — RFC 4180 CSV parsing (handles quoted fields, multiline values, BOM)
- Chart.js 4.x via CDN — bar charts (changes over time, module breakdown)
- No npm, no bundler, no framework, no TypeScript

## File Structure

- `index.html` — single page, loads all scripts/styles, Tailwind config
- `css/style.css` — custom component styles (card, badge, button, table, input)
- `js/utils.js` — constants (operation labels/colors), helpers (formatting, escaping, truncation), Counter class, inline SVG icons
- `js/parser.js` — CSV parsing logic (ported from Python `audit_log_parser.py`). Exports `parseAuditCsv(text, filename)` and `groupEntriesForTimeline(entries)`.
- `js/charts.js` — Chart.js chart creation/destruction. Exports `createDateChart()`, `createModuleChart()`, `destroyCharts()`.
- `js/app.js` — state object, `render()` dispatcher, three view renderers (Upload, Dashboard, Timeline), event binding.

## Architecture

- **State**: plain object (`state`) in `app.js`; `render()` checks `state.view` and calls the appropriate renderer
- **Rendering**: each renderer builds HTML via template literals, sets `innerHTML` on `#app`, then calls a `bindXxxEvents()` function to attach event listeners
- **Charts**: Chart.js instances tracked globally; `destroyCharts()` called before every render to prevent memory leaks
- **Three views**: Upload → Dashboard → Timeline (drill-down per subject or config area)
- All CSV processing happens client-side — files never leave the browser

## Coding Conventions

- No build step — all JS uses plain functions, no `import`/`export`
- Use `const`/`let`, template literals, arrow functions
- Functions and variables use camelCase
- Always escape user data with `escapeHtml()` before inserting into HTML
- DOM rendering via template literals + `innerHTML`
- Event handlers attached after render via `querySelector` + `addEventListener`

## CSV Format

Parses SAP SuccessFactors Change Audit Report CSVs with:
- Variable-length header metadata section (key-value pairs before first blank line)
- Data columns resolved by header name (`buildColumnMap`), supporting both layouts: legacy 31-column and newer 33-column (adds `Business Key` + `Correlation ID` before `Field Name`). Columns: Changed By, Proxy, Subject, Module, Contexts 1-5, Field, Old/New Value, Operation, Timestamp, Effective Date/Sequence
- BOM may be attached to the first line (legacy) or sit on its own line (newer exports) — both are stripped before header parsing
- Report types: `CAL-*`, `RBP_ROLE_CHANGE_REPORT`, `OTHER_CONFIGURATION_CHANGES_AUDIT_REPORT`
- Operation codes: U (Update), I (Insert), D (Delete), COR (Correct), EDU (Edit/Update effective-dated)

## Testing

- Open `index.html` in a browser (use `python -m http.server 8000` or any static server for full CDN loading)
- Test with real SAP SF Change Audit Report CSVs
- Verify: BOM handling, multiline quoted fields, multiple files, empty reports
- Check charts render correctly, tables paginate, filters work, export/copy functions work
- Parser regression tests: `node tests/parser.test.mjs` (covers both the 31-column and 33-column formats; loads the real `parser.js` + PapaParse, no npm install needed)
