/**
 * Change Audit Log CSV parser — JavaScript port of audit_log_parser.py.
 *
 * Parses SAP SuccessFactors Change Audit Report CSV files into structured
 * analysis objects. Uses PapaParse for RFC 4180-compliant CSV parsing.
 *
 * Entry shape (AuditEntryDTO):
 * {
 *   changed_by_first_name, changed_by_last_name, changed_by_username,
 *   proxy_first_name, proxy_last_name, proxy_username,
 *   provisioning_user_id, provisioning_user_email,
 *   subject_first_name, subject_last_name, subject_id, subject_id_type,
 *   module, functional_area, functional_sub_area,
 *   contexts: [{key, value}],
 *   field_name, old_value, new_value, operation,
 *   timestamp (ISO string), effective_start_date (string|null),
 *   effective_sequence (number|null)
 * }
 */

/* ── Column indices (31-column format) ─────────────────────── */
const COL_CHANGED_BY_FIRST = 0;
const COL_CHANGED_BY_LAST = 1;
const COL_CHANGED_BY_USER = 2;
const COL_PROXY_FIRST = 3;
const COL_PROXY_LAST = 4;
const COL_PROXY_USER = 5;
const COL_PROV_USER_ID = 6;
const COL_PROV_USER_EMAIL = 7;
const COL_SUBJECT_FIRST = 8;
const COL_SUBJECT_LAST = 9;
const COL_SUBJECT_ID = 10;
const COL_MODULE = 11;
const COL_FUNC_AREA = 12;
const COL_FUNC_SUB_AREA = 13;
const COL_CTX1_KEY = 14;
const COL_CTX1_VAL = 15;
const COL_CTX2_KEY = 16;
const COL_CTX2_VAL = 17;
const COL_CTX3_KEY = 18;
const COL_CTX3_VAL = 19;
const COL_CTX4_KEY = 20;
const COL_CTX4_VAL = 21;
const COL_CTX5_KEY = 22;
const COL_CTX5_VAL = 23;
const COL_FIELD_NAME = 24;
const COL_OLD_VALUE = 25;
const COL_NEW_VALUE = 26;
const COL_OPERATION = 27;
const COL_TIMESTAMP = 28;
const COL_EFF_START = 29;
const COL_EFF_SEQ = 30;

const EXPECTED_COLUMNS = 31;
const SUBJECT_ID_RE = /^(.+?)\s*\(([^)]+)\)\s*$/;

/* ── Helpers ───────────────────────────────────────────────── */

function stripBom(text) {
  return text.replace(/^\uFEFF/, '');
}

function isBlank(v) {
  return v == null || v.trim() === '';
}

function clean(v) {
  if (!v) return null;
  v = v.trim();
  if (!v) return null;
  return v.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

function parseTimestamp(val) {
  if (!val) return null;
  val = val.trim();
  if (!val) return null;

  // Try native Date parsing (handles ISO formats)
  let d = new Date(val);
  if (!isNaN(d.getTime())) return d;

  // Try with T separator for space-separated format
  d = new Date(val.replace(' ', 'T'));
  if (!isNaN(d.getTime())) return d;

  return null;
}

function parseDate(val) {
  if (!val) return null;
  val = val.trim();
  if (!val) return null;

  // YYYY-MM-DD
  let m = val.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (m) return val;

  // MM/DD/YYYY
  m = val.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    return `${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`;
  }

  // DD/MM/YYYY — try if first number > 12
  m = val.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m && parseInt(m[1]) > 12) {
    return `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`;
  }

  return val; // return as-is
}

function parseSubjectId(raw) {
  if (isBlank(raw)) return [null, null];
  raw = raw.trim();
  const m = SUBJECT_ID_RE.exec(raw);
  if (m) return [m[1].trim(), m[2].trim()];
  return [raw, null];
}

function detectReportType(reportName) {
  const name = reportName.toUpperCase();
  if (name.startsWith('CAL')) return 'CAL';
  if (name.includes('RBP_ROLE_CHANGE')) return 'RBP';
  if (name.includes('OTHER_CONFIGURATION')) return 'OTHER_CONFIG';
  return 'CAL';
}

function parseHeaderMetadata(lines) {
  const meta = {};
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed) break;
    const idx = trimmed.indexOf(',');
    if (idx === -1) {
      meta[trimmed] = '';
    } else {
      const key = trimmed.slice(0, idx).trim();
      let value = trimmed.slice(idx + 1).trim();
      // Strip surrounding quotes
      if (value.startsWith('"') && value.endsWith('"')) {
        value = value.slice(1, -1);
      }
      meta[key] = value;
    }
  }
  return meta;
}

function parseMetaList(val) {
  if (isBlank(val)) return [];
  let v = val.trim();
  if (v.startsWith('"') && v.endsWith('"')) v = v.slice(1, -1);
  return v.split(',').map(s => s.trim()).filter(Boolean);
}

/* ── Main Parser ───────────────────────────────────────────── */

/**
 * Parse a Change Audit Report CSV string into an analysis object.
 * @param {string} text - Raw file text (UTF-8, may include BOM)
 * @param {string} filename - Original filename for warnings
 * @returns {object} AuditReportDTO-shaped object
 */
function parseAuditCsv(text, filename = 'unknown') {
  const startTime = performance.now();
  const warnings = [];

  // Strip BOM
  text = stripBom(text);

  // Split into header section and data section at first blank line
  const lines = text.split('\n');
  const headerLines = [];
  let dataStartIdx = 0;
  let foundBlank = false;

  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() === '') {
      dataStartIdx = i + 1;
      foundBlank = true;
      break;
    }
    headerLines.push(lines[i]);
  }

  if (!foundBlank) {
    warnings.push('No header section found (no blank line separator)');
    dataStartIdx = 0;
  }

  // Parse header metadata
  const meta = (headerLines.length > 0 && dataStartIdx > 0)
    ? parseHeaderMetadata(headerLines)
    : {};

  const reportName = meta['Report Name'] || 'Unknown Report';
  const reportGuid = meta['Report GUID'] || '';
  const reportCreator = meta['Report Creator User ID'] || '';
  const dataSubject = meta['Data Subject'] || null;
  const dataOperator = meta['Data Operator'] || null;
  const timeStartStr = meta['Time Range (Start)'] || '';
  const timeEndStr = meta['Time Range (End)'] || '';

  const reportType = detectReportType(reportName);
  const modules = parseMetaList(meta['Modules']);
  const functionalAreas = parseMetaList(meta['Functional Areas']);

  const timeRangeStart = parseTimestamp(timeStartStr);
  const timeRangeEnd = parseTimestamp(timeEndStr);

  // Parse data rows using PapaParse
  const dataText = lines.slice(dataStartIdx).join('\n');
  const parsed = Papa.parse(dataText, {
    header: false,
    skipEmptyLines: true,
  });

  if (!parsed.data || parsed.data.length === 0) {
    const elapsed = Math.round(performance.now() - startTime);
    return {
      report_name: reportName,
      report_guid: reportGuid,
      report_creator: reportCreator,
      report_type: reportType,
      data_subject: dataSubject,
      data_operator: dataOperator,
      time_range_start: timeRangeStart ? timeRangeStart.toISOString() : null,
      time_range_end: timeRangeEnd ? timeRangeEnd.toISOString() : null,
      modules,
      functional_areas: functionalAreas,
      entries: [],
      total_entries: 0,
      operation_breakdown: {},
      module_breakdown: {},
      functional_area_breakdown: {},
      top_changers: [],
      top_changed_fields: [],
      subjects: [],
      config_area_groups: [],
      changes_by_date: {},
      parse_time_ms: elapsed,
      parse_warnings: warnings,
    };
  }

  // First row is column headers
  const columnHeaders = parsed.data[0];
  const numCols = columnHeaders.length;
  if (numCols !== EXPECTED_COLUMNS) {
    warnings.push(
      `Expected ${EXPECTED_COLUMNS} columns, got ${numCols}. ` +
      'Parsing will use positional indices — results may be inaccurate.'
    );
  }

  // Parse all data rows
  const entries = [];
  for (let i = 1; i < parsed.data.length; i++) {
    let row = parsed.data[i];

    // Skip empty rows
    if (!row || row.every(c => !c || c.trim() === '')) continue;

    // Pad short rows
    while (row.length < EXPECTED_COLUMNS) row.push('');

    try {
      // Parse subject ID
      const subjectIdRaw = row[COL_SUBJECT_ID].trim();
      const [subjectId, subjectIdType] = parseSubjectId(subjectIdRaw);

      // Build context list
      const contexts = [];
      const ctxPairs = [
        [COL_CTX1_KEY, COL_CTX1_VAL],
        [COL_CTX2_KEY, COL_CTX2_VAL],
        [COL_CTX3_KEY, COL_CTX3_VAL],
        [COL_CTX4_KEY, COL_CTX4_VAL],
        [COL_CTX5_KEY, COL_CTX5_VAL],
      ];
      for (const [keyIdx, valIdx] of ctxPairs) {
        const k = row[keyIdx].trim();
        const v = row[valIdx].trim();
        if (k) contexts.push({ key: k, value: v });
      }

      // Parse timestamp
      const ts = parseTimestamp(row[COL_TIMESTAMP]);
      if (!ts) {
        warnings.push(`Row ${i}: unparseable timestamp '${row[COL_TIMESTAMP].trim()}'`);
        continue;
      }

      // Parse effective sequence
      const effSeqRaw = row[COL_EFF_SEQ].trim();
      let effSeq = null;
      if (effSeqRaw && effSeqRaw !== '0') {
        const parsed = parseInt(effSeqRaw, 10);
        if (!isNaN(parsed)) effSeq = parsed;
      } else if (effSeqRaw === '0') {
        effSeq = 0;
      }

      entries.push({
        changed_by_first_name: row[COL_CHANGED_BY_FIRST].trim(),
        changed_by_last_name: row[COL_CHANGED_BY_LAST].trim(),
        changed_by_username: row[COL_CHANGED_BY_USER].trim(),
        proxy_first_name: clean(row[COL_PROXY_FIRST]),
        proxy_last_name: clean(row[COL_PROXY_LAST]),
        proxy_username: clean(row[COL_PROXY_USER]),
        provisioning_user_id: clean(row[COL_PROV_USER_ID]),
        provisioning_user_email: clean(row[COL_PROV_USER_EMAIL]),
        subject_first_name: clean(row[COL_SUBJECT_FIRST]),
        subject_last_name: clean(row[COL_SUBJECT_LAST]),
        subject_id: subjectId,
        subject_id_type: subjectIdType,
        module: row[COL_MODULE].trim(),
        functional_area: row[COL_FUNC_AREA].trim(),
        functional_sub_area: clean(row[COL_FUNC_SUB_AREA]),
        contexts,
        field_name: row[COL_FIELD_NAME].trim(),
        old_value: clean(row[COL_OLD_VALUE]),
        new_value: clean(row[COL_NEW_VALUE]),
        operation: row[COL_OPERATION].trim(),
        timestamp: ts.toISOString(),
        effective_start_date: parseDate(row[COL_EFF_START]),
        effective_sequence: effSeq,
      });
    } catch (e) {
      warnings.push(`Row ${i}: skipped — ${e.message}`);
    }
  }

  // ── Build summaries ───────────────────────────────────────
  const total = entries.length;

  const opCounter = new Counter();
  const moduleCounter = new Counter();
  const faCounter = new Counter();
  const changerCounter = new Counter();
  const fieldCounter = new Counter();
  const dateCounter = new Counter();
  const fieldOps = {}; // field -> Counter

  const subjectMap = {};
  const configAreaMap = {};

  for (const e of entries) {
    opCounter.increment(e.operation);
    moduleCounter.increment(e.module);
    faCounter.increment(e.functional_area);
    changerCounter.increment(e.changed_by_username);
    fieldCounter.increment(e.field_name);

    // Date from ISO timestamp
    const dateStr = e.timestamp.slice(0, 10);
    dateCounter.increment(dateStr);

    // Track per-field operations
    if (!fieldOps[e.field_name]) fieldOps[e.field_name] = new Counter();
    fieldOps[e.field_name].increment(e.operation);

    // Track subjects or config areas
    const sid = e.subject_id || '';
    if (sid) {
      if (!subjectMap[sid]) {
        const nameParts = [];
        if (e.subject_first_name) nameParts.push(e.subject_first_name);
        if (e.subject_last_name) nameParts.push(e.subject_last_name);
        subjectMap[sid] = {
          id: sid,
          id_type: e.subject_id_type,
          name: nameParts.length > 0 ? nameParts.join(' ') : sid,
          change_count: 0,
          first_change: e.timestamp,
          last_change: e.timestamp,
          modules: new Set(),
        };
      }
      const s = subjectMap[sid];
      s.change_count++;
      s.modules.add(e.module);
      if (e.timestamp < s.first_change) s.first_change = e.timestamp;
      if (e.timestamp > s.last_change) s.last_change = e.timestamp;
    } else {
      const areaKey = `${e.module}||${e.functional_area}`;
      if (!configAreaMap[areaKey]) {
        configAreaMap[areaKey] = {
          module: e.module,
          functional_area: e.functional_area,
          change_count: 0,
          first_change: e.timestamp,
          last_change: e.timestamp,
        };
      }
      const ca = configAreaMap[areaKey];
      ca.change_count++;
      if (e.timestamp < ca.first_change) ca.first_change = e.timestamp;
      if (e.timestamp > ca.last_change) ca.last_change = e.timestamp;
    }
  }

  // Build changer info lookup
  const changerInfo = {};
  for (const e of entries) {
    const uname = e.changed_by_username;
    if (uname && !changerInfo[uname]) {
      const nameParts = [];
      if (e.changed_by_first_name) nameParts.push(e.changed_by_first_name);
      if (e.changed_by_last_name) nameParts.push(e.changed_by_last_name);
      changerInfo[uname] = {
        username: uname,
        name: nameParts.length > 0 ? nameParts.join(' ') : uname,
      };
    }
  }

  const topChangers = changerCounter.mostCommon(10).map(([uname, count]) => ({
    ...(changerInfo[uname] || { username: uname, name: uname }),
    count,
  }));

  const topChangedFields = fieldCounter.mostCommon(10).map(([fname, count]) => ({
    field: fname,
    count,
    most_common_operation: fieldOps[fname]
      ? fieldOps[fname].mostCommon(1)[0][0]
      : 'U',
  }));

  // Convert subject sets to sorted arrays
  const subjects = Object.values(subjectMap)
    .map(s => ({
      ...s,
      modules: [...s.modules].sort(),
    }))
    .sort((a, b) => b.change_count - a.change_count);

  const configAreaGroups = Object.values(configAreaMap)
    .sort((a, b) => b.change_count - a.change_count);

  // Sort date counter chronologically
  const changesByDate = {};
  dateCounter.entries()
    .sort((a, b) => a[0].localeCompare(b[0]))
    .forEach(([date, count]) => { changesByDate[date] = count; });

  const elapsed = Math.round(performance.now() - startTime);

  return {
    report_name: reportName,
    report_guid: reportGuid,
    report_creator: reportCreator,
    report_type: reportType,
    data_subject: dataSubject,
    data_operator: dataOperator,
    time_range_start: timeRangeStart ? timeRangeStart.toISOString() : null,
    time_range_end: timeRangeEnd ? timeRangeEnd.toISOString() : null,
    modules,
    functional_areas: functionalAreas,
    entries,
    total_entries: total,
    operation_breakdown: opCounter.toObject(),
    module_breakdown: moduleCounter.toSortedObject(),
    functional_area_breakdown: faCounter.toSortedObject(),
    top_changers: topChangers,
    top_changed_fields: topChangedFields,
    subjects,
    config_area_groups: configAreaGroups,
    changes_by_date: changesByDate,
    parse_time_ms: elapsed,
    parse_warnings: warnings,
  };
}

/* ── Timeline Grouping ─────────────────────────────────────── */

/**
 * Group entries for the timeline view.
 * Groups by: timestamp + changer + subject + effective date + sequence.
 * Returns groups sorted by timestamp descending.
 */
function groupEntriesForTimeline(entries) {
  const map = new Map();

  for (const e of entries) {
    const groupKey = [
      e.timestamp,
      e.changed_by_username,
      e.subject_id || '',
      e.effective_start_date || '',
      e.effective_sequence != null ? String(e.effective_sequence) : '',
    ].join('|');

    let group = map.get(groupKey);
    if (!group) {
      const proxyParts = [];
      if (e.proxy_first_name) proxyParts.push(e.proxy_first_name);
      if (e.proxy_last_name) proxyParts.push(e.proxy_last_name);

      group = {
        key: groupKey,
        timestamp: e.timestamp,
        changedBy: changerDisplayName(e),
        changedByUsername: e.changed_by_username,
        proxyInfo: proxyParts.length > 0
          ? `via ${proxyParts.join(' ')} (${e.proxy_username})`
          : null,
        module: e.module,
        functionalArea: e.functional_area,
        functionalSubArea: e.functional_sub_area,
        contexts: e.contexts,
        operation: e.operation,
        effectiveStartDate: e.effective_start_date,
        effectiveSequence: e.effective_sequence,
        fields: [],
      };
      map.set(groupKey, group);
    }

    if (e.field_name || e.old_value || e.new_value) {
      group.fields.push({
        field_name: e.field_name,
        old_value: e.old_value,
        new_value: e.new_value,
      });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    // Primary: timestamp descending (newest first)
    const tsDiff = new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime();
    if (tsDiff !== 0) return tsDiff;

    // Tiebreaker 1: effective start date descending (missing values sort last)
    const aEff = a.effectiveStartDate || '';
    const bEff = b.effectiveStartDate || '';
    if (aEff !== bEff) {
      if (!aEff) return 1;
      if (!bEff) return -1;
      return bEff.localeCompare(aEff);
    }

    // Tiebreaker 2: effective sequence descending (null sorts last)
    const aSeq = a.effectiveSequence;
    const bSeq = b.effectiveSequence;
    if (aSeq !== bSeq) {
      if (aSeq == null) return 1;
      if (bSeq == null) return -1;
      return bSeq - aSeq;
    }

    return 0;
  });
}
