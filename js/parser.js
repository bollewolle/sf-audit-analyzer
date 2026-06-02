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
 *   business_key, correlation_id,
 *   field_name, old_value, new_value, operation,
 *   timestamp (ISO string), effective_start_date (string|null),
 *   effective_sequence (number|null)
 * }
 */

/* ── Column layout ─────────────────────────────────────────────
 * Columns are resolved by header name (see buildColumnMap) so the
 * parser handles both the legacy 31-column export and the newer
 * 33-column export, which inserts "Business Key" and "Correlation ID"
 * between the context columns and "Field Name". The positional indices
 * below are used only as a fallback when the header row can't be
 * matched by name.
 */
const LEGACY_INDICES = {
  changed_by_first: 0, changed_by_last: 1, changed_by_user: 2,
  proxy_first: 3, proxy_last: 4, proxy_user: 5,
  prov_user_id: 6, prov_user_email: 7,
  subject_first: 8, subject_last: 9, subject_id: 10,
  module: 11, func_area: 12, func_sub_area: 13,
  ctx_keys: [14, 16, 18, 20, 22],
  ctx_vals: [15, 17, 19, 21, 23],
  business_key: -1, correlation_id: -1,
  field_name: 24, old_value: 25, new_value: 26,
  operation: 27, timestamp: 28, eff_start: 29, eff_seq: 30,
};

const SUBJECT_ID_RE = /^(.+?)\s*\(([^)]+)\)\s*$/;

/* ── Helpers ───────────────────────────────────────────────── */

function stripBom(text) {
  return text.replace(/^\uFEFF/, '');
}

/** Read a cell by column index, tolerating missing/short rows. */
function cell(row, idx) {
  if (idx == null || idx < 0 || idx >= row.length) return '';
  const v = row[idx];
  return v == null ? '' : v;
}

/**
 * Resolve column positions from the data header row by matching header
 * names. This makes the parser robust to the legacy 31-column layout, the
 * newer 33-column layout (extra "Business Key" / "Correlation ID" columns),
 * and any future column re-ordering. Returns a map of logical name -> index
 * (-1 when not found), or null if essential columns can't be located.
 */
function buildColumnMap(headers) {
  const map = {
    changed_by_first: -1, changed_by_last: -1, changed_by_user: -1,
    proxy_first: -1, proxy_last: -1, proxy_user: -1,
    prov_user_id: -1, prov_user_email: -1,
    subject_first: -1, subject_last: -1, subject_id: -1,
    module: -1, func_area: -1, func_sub_area: -1,
    ctx_keys: [-1, -1, -1, -1, -1],
    ctx_vals: [-1, -1, -1, -1, -1],
    business_key: -1, correlation_id: -1,
    field_name: -1, old_value: -1, new_value: -1,
    operation: -1, timestamp: -1, eff_start: -1, eff_seq: -1,
  };

  headers.forEach((raw, i) => {
    // Normalise: lowercase, collapse any non-alphanumeric run to a space.
    const h = String(raw == null ? '' : raw)
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, ' ')
      .trim();

    const ctxM = h.match(/^context\s*([1-5])\s*(key|value)$/);
    if (ctxM) {
      const n = parseInt(ctxM[1], 10) - 1;
      if (ctxM[2] === 'key') map.ctx_keys[n] = i;
      else map.ctx_vals[n] = i;
      return;
    }
    if (h.includes('changed by')) {
      if (h.includes('first')) map.changed_by_first = i;
      else if (h.includes('last')) map.changed_by_last = i;
      else if (h.includes('username')) map.changed_by_user = i;
      return;
    }
    if (h.includes('proxy') || h.includes('delegatee')) {
      if (h.includes('first')) map.proxy_first = i;
      else if (h.includes('last')) map.proxy_last = i;
      else if (h.includes('username')) map.proxy_user = i;
      return;
    }
    if (h.includes('provisioning user')) {
      if (h.includes('email')) map.prov_user_email = i;
      else if (h.includes('id')) map.prov_user_id = i;
      return;
    }
    if (h.includes('subject')) {
      if (h.includes('first')) map.subject_first = i;
      else if (h.includes('last')) map.subject_last = i;
      else if (h.includes('id')) map.subject_id = i;
      return;
    }
    if (h === 'module') { map.module = i; return; }
    if (h.includes('functional sub area')) { map.func_sub_area = i; return; }
    if (h.includes('functional area')) { map.func_area = i; return; }
    if (h.includes('business key')) { map.business_key = i; return; }
    if (h.includes('correlation id')) { map.correlation_id = i; return; }
    if (h.includes('field name')) { map.field_name = i; return; }
    if (h.includes('old value')) { map.old_value = i; return; }
    if (h.includes('new value')) { map.new_value = i; return; }
    if (h.includes('operation')) { map.operation = i; return; }
    if (h.includes('timestamp')) { map.timestamp = i; return; }
    if (h.includes('effective start date')) { map.eff_start = i; return; }
    if (h.includes('effective sequence')) { map.eff_seq = i; return; }
  });

  // Essential columns we can't sensibly parse without.
  if (map.timestamp < 0 || map.operation < 0 || map.module < 0) return null;
  return map;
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

  // Strip BOM, then drop any leading blank lines. Newer SF exports place the
  // BOM on a line of its own; once the BOM is removed that leaves an empty
  // first line which would otherwise be mistaken for the header/data separator.
  text = stripBom(text);
  text = text.replace(/^(?:[ \t]*\r?\n)+/, '');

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

  // First row is column headers — resolve column positions by name so the
  // 31-column and 33-column layouts both parse correctly.
  const columnHeaders = parsed.data[0];
  let col = buildColumnMap(columnHeaders);
  if (!col) {
    warnings.push(
      `Could not match expected columns by header name (got ${columnHeaders.length} ` +
      'columns). Falling back to the legacy 31-column positional layout — ' +
      'results may be inaccurate.'
    );
    col = LEGACY_INDICES;
  }

  // Parse all data rows
  const entries = [];
  for (let i = 1; i < parsed.data.length; i++) {
    let row = parsed.data[i];

    // Skip empty rows
    if (!row || row.every(c => !c || c.trim() === '')) continue;

    try {
      // Parse subject ID
      const subjectIdRaw = cell(row, col.subject_id).trim();
      const [subjectId, subjectIdType] = parseSubjectId(subjectIdRaw);

      // Build context list
      const contexts = [];
      for (let c = 0; c < col.ctx_keys.length; c++) {
        const k = cell(row, col.ctx_keys[c]).trim();
        const v = cell(row, col.ctx_vals[c]).trim();
        if (k) contexts.push({ key: k, value: v });
      }

      // Parse timestamp
      const tsRaw = cell(row, col.timestamp);
      const ts = parseTimestamp(tsRaw);
      if (!ts) {
        warnings.push(`Row ${i}: unparseable timestamp '${tsRaw.trim()}'`);
        continue;
      }

      // Parse effective sequence
      const effSeqRaw = cell(row, col.eff_seq).trim();
      let effSeq = null;
      if (effSeqRaw && effSeqRaw !== '0') {
        const parsed = parseInt(effSeqRaw, 10);
        if (!isNaN(parsed)) effSeq = parsed;
      } else if (effSeqRaw === '0') {
        effSeq = 0;
      }

      entries.push({
        changed_by_first_name: cell(row, col.changed_by_first).trim(),
        changed_by_last_name: cell(row, col.changed_by_last).trim(),
        changed_by_username: cell(row, col.changed_by_user).trim(),
        proxy_first_name: clean(cell(row, col.proxy_first)),
        proxy_last_name: clean(cell(row, col.proxy_last)),
        proxy_username: clean(cell(row, col.proxy_user)),
        provisioning_user_id: clean(cell(row, col.prov_user_id)),
        provisioning_user_email: clean(cell(row, col.prov_user_email)),
        subject_first_name: clean(cell(row, col.subject_first)),
        subject_last_name: clean(cell(row, col.subject_last)),
        subject_id: subjectId,
        subject_id_type: subjectIdType,
        module: cell(row, col.module).trim(),
        functional_area: cell(row, col.func_area).trim(),
        functional_sub_area: clean(cell(row, col.func_sub_area)),
        contexts,
        business_key: clean(cell(row, col.business_key)),
        correlation_id: clean(cell(row, col.correlation_id)),
        field_name: cell(row, col.field_name).trim(),
        old_value: clean(cell(row, col.old_value)),
        new_value: clean(cell(row, col.new_value)),
        operation: cell(row, col.operation).trim(),
        timestamp: ts.toISOString(),
        effective_start_date: parseDate(cell(row, col.eff_start)),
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
