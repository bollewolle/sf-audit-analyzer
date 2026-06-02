/**
 * Regression tests for js/parser.js (parseAuditCsv).
 *
 * No build step / framework: this harness loads the real parser.js + utils.js
 * sources and the real PapaParse into a Node `vm` context, exactly as the
 * browser would, then asserts parsing behaviour.
 *
 * Run with:  node tests/parser.test.mjs
 *
 * All sample data below is fully synthetic — fake names and IDs only.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __dirname = dirname(fileURLToPath(import.meta.url));
const root = join(__dirname, '..');

/* ── Load the real parser into a browser-like sandbox ──────────── */

const papaSrc = readFileSync(join(__dirname, 'vendor', 'papaparse.min.js'), 'utf8');
const utilsSrc = readFileSync(join(root, 'js', 'utils.js'), 'utf8');
const parserSrc = readFileSync(join(root, 'js', 'parser.js'), 'utf8');

const sandbox = { performance, console };
sandbox.window = sandbox;
sandbox.self = sandbox;
sandbox.globalThis = sandbox;
vm.createContext(sandbox);

// Run everything in a single script so class/function declarations share scope,
// then export the parser entry points onto the context global.
const combined = [
  papaSrc,
  utilsSrc,
  parserSrc,
  'globalThis.__exports = { parseAuditCsv, groupEntriesForTimeline };',
].join('\n;\n');
vm.runInContext(combined, sandbox, { filename: 'bundle.js' });

const { parseAuditCsv } = sandbox.__exports;

/* ── Tiny assert helper ────────────────────────────────────────── */

let passed = 0;
const failures = [];
function check(name, cond, detail = '') {
  if (cond) { passed++; }
  else { failures.push(`${name}${detail ? ' — ' + detail : ''}`); }
}

/* ── CSV builders (RFC 4180 quoting) ───────────────────────────── */

const BOM = '﻿';

function csvField(v) {
  v = v == null ? '' : String(v);
  return /[",\n\r]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v;
}
function csvRow(fields) {
  return fields.map(csvField).join(',');
}

// 33-column header (new format) exactly as exported by SF.
const HEADER_33 = [
  'Changed By User (First Name)', 'Changed By User (Last Name)', 'Changed By User (Username)',
  'Proxy/Delegatee: Logged in User (First Name) ', 'Proxy/Delegatee: Logged in User (Last Name) ',
  'Proxy/Delegatee: Logged in User (Username) ', 'Provisioning User ID', 'Provisioning User Email',
  'Subject User (First Name)', 'Subject User (Last Name)', 'Subject User (ID)',
  'Module', 'Functional Area', 'Functional Sub Area',
  'Context 1 Key', 'Context1 Value', 'Context 2 Key', 'Context2 Value', 'Context 3 Key', 'Context3 Value',
  'Context 4 Key', 'Context4 Value', 'Context 5 Key', 'Context5 Value',
  'Business Key', 'Correlation ID',
  'Field Name', 'Old Value', 'New Value', 'Operation Performed', 'Timestamp',
  'Effective Start Date', 'Effective Sequence',
];

// 31-column header (legacy format) = new header minus Business Key + Correlation ID.
const HEADER_31 = HEADER_33.filter(h => h !== 'Business Key' && h !== 'Correlation ID');

// Build a 33-field data row from a sparse spec.
function row33(o) {
  return [
    o.cbf || '', o.cbl || '', o.cbu || '',
    '', '', '', '', '',
    o.sf || '', o.sl || '', o.sid || '',
    o.module || '', o.fa || '', o.fsa || '',
    o.ctxk || '', o.ctxv || '', '', '', '', '', '', '', '', '',
    o.bk || '', o.cid || '',
    o.field || '', o.oldv || '', o.newv || '', o.op || 'U', o.ts || '',
    o.eff || '', o.seq || '',
  ];
}
const row31 = (o) => row33(o).filter((_, i) => i !== 24 && i !== 25);

/* ── Test 1: NEW 33-column format, BOM on its own line ─────────── */
{
  const lines = [
    BOM,                                  // BOM on a line of its own
    'Report Name,CAL_NEW_FORMAT_TEST',
    'Report GUID,GUID-NEW-001',
    'Modules,"Employee Central, Recruiting"',
    '',                                   // blank line separates metadata from data
    csvRow(HEADER_33),
    csvRow(row33({
      cbf: 'Ada', cbl: 'Lovelace', cbu: 'alovelace',
      sf: 'Grace', sl: 'Hopper', sid: 'Grace Hopper (12345)',
      module: 'Employee Central', fa: 'Job Information',
      ctxk: 'Country', ctxv: 'USA',
      bk: 'BK-001', cid: 'COR-001',
      field: 'jobTitle', oldv: 'Engineer', newv: 'Senior Engineer',
      op: 'U', ts: '2026-05-01 10:15:00', eff: '2026-05-01', seq: '0',
    })),
    // Row with a quoted multi-line value containing a comma — exercises the
    // real CSV parser (would break naive split(',')/line parsing).
    csvRow(row33({
      cbf: 'Alan', cbl: 'Turing', cbu: 'aturing',
      sf: 'Katherine', sl: 'Johnson', sid: 'Katherine Johnson (67890)',
      module: 'RBP', fa: 'Permission Role',
      field: 'permissions', oldv: '', newv: 'Read, Write\nAdmin: full',
      op: 'I', ts: '2026-05-02 09:00:00', eff: '', seq: '',
    })),
  ];
  const csv = lines.join('\n');
  const r = parseAuditCsv(csv, 'new-format.csv');

  check('new: report name', r.report_name === 'CAL_NEW_FORMAT_TEST', r.report_name);
  check('new: report type CAL', r.report_type === 'CAL', r.report_type);
  check('new: entry count == 2', r.total_entries === 2, `got ${r.total_entries}`);
  check('new: no parse warnings', r.parse_warnings.length === 0, JSON.stringify(r.parse_warnings));
  check('new: business_key captured', r.entries[0].business_key === 'BK-001', r.entries[0].business_key);
  check('new: correlation_id captured', r.entries[0].correlation_id === 'COR-001', r.entries[0].correlation_id);
  check('new: field shift correct (timestamp parsed)',
    r.entries[0].timestamp.startsWith('2026-05-01'), r.entries[0].timestamp);
  check('new: quoted multiline value preserved',
    r.entries[1].new_value === 'Read, Write\nAdmin: full', JSON.stringify(r.entries[1].new_value));
  check('new: context parsed', r.entries[0].contexts[0]?.value === 'USA',
    JSON.stringify(r.entries[0].contexts));
}

/* ── Test 2: LEGACY 31-column format, BOM attached to first line ─ */
{
  const lines = [
    BOM + 'Report Name,RBP_ROLE_CHANGE_REPORT',  // BOM attached to first line
    'Report GUID,GUID-OLD-001',
    '',
    csvRow(HEADER_31),
    csvRow(row31({
      cbf: 'Charles', cbl: 'Babbage', cbu: 'cbabbage',
      sf: 'Ada', sl: 'Lovelace', sid: 'Ada Lovelace (11111)',
      module: 'RBP', fa: 'Permission Role',
      field: 'roleName', oldv: 'Viewer', newv: 'Editor',
      op: 'U', ts: '2026-04-10 08:30:00', eff: '2026-04-10', seq: '0',
    })),
    csvRow(row31({
      cbf: 'Charles', cbl: 'Babbage', cbu: 'cbabbage',
      sf: 'Ada', sl: 'Lovelace', sid: 'Ada Lovelace (11111)',
      module: 'RBP', fa: 'Permission Role',
      field: 'permission', oldv: '', newv: 'Manage Users',
      op: 'I', ts: '2026-04-10 08:30:00', eff: '2026-04-10', seq: '0',
    })),
  ];
  const csv = lines.join('\n');
  const r = parseAuditCsv(csv, 'old-format.csv');

  check('old: report name', r.report_name === 'RBP_ROLE_CHANGE_REPORT', r.report_name);
  check('old: report type RBP', r.report_type === 'RBP', r.report_type);
  check('old: entry count == 2', r.total_entries === 2, `got ${r.total_entries}`);
  check('old: no parse warnings', r.parse_warnings.length === 0, JSON.stringify(r.parse_warnings));
  check('old: no business_key column', r.entries[0].business_key == null, r.entries[0].business_key);
  check('old: subject id split (name + parenthetical id)',
    r.entries[0].subject_id === 'Ada Lovelace' && r.entries[0].subject_id_type === '11111',
    `${r.entries[0].subject_id}/${r.entries[0].subject_id_type}`);
  check('old: field/operation aligned',
    r.entries[0].field_name === 'roleName' && r.entries[0].operation === 'U',
    `${r.entries[0].field_name}/${r.entries[0].operation}`);
}

/* ── Report ────────────────────────────────────────────────────── */

console.log(`\n${passed} checks passed, ${failures.length} failed.`);
if (failures.length) {
  console.error('\nFAILURES:');
  for (const f of failures) console.error('  ✗ ' + f);
  process.exit(1);
}
console.log('✓ All parser regression tests passed.');
