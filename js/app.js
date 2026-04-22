/**
 * Main application — state management, view rendering, event binding.
 * Three views: Upload → Dashboard → Timeline (drill-down).
 */

/* ── State ─────────────────────────────────────────────────── */

const state = {
  view: 'upload',       // 'upload' | 'dashboard' | 'timeline'
  files: [],            // File objects
  reports: null,        // AuditReportDTO[] | null
  activeTab: 0,
  drillDown: null,      // { kind, subject/area, changerFilter }
  // Dashboard sub-state
  subjectSearch: '',
  subjectSort: 'count', // 'count' | 'name' | 'date'
  subjectPage: 0,
  changerFilter: null,
  // Timeline sub-state
  moduleFilter: '',
  opFilter: '',
  fieldSearch: '',
  sortOrder: 'newest',  // 'newest' | 'oldest'
  timelinePage: 0,
  collapsedGroups: new Set(),
  expandedValues: new Set(),
  // Loading
  loading: false,
  progress: '',
};

const $app = () => document.getElementById('app');

/* ── Render Dispatcher ─────────────────────────────────────── */

function render() {
  destroyCharts();
  if (state.view === 'timeline') {
    renderTimelineView();
  } else if (state.view === 'dashboard') {
    renderDashboardView();
  } else {
    renderUploadView();
  }
}

/* ── Toast ─────────────────────────────────────────────────── */

function showToast(message, variant = 'success') {
  const existing = document.getElementById('toast');
  if (existing) existing.remove();

  const bgClass = variant === 'error'
    ? 'bg-red-600'
    : variant === 'warning' ? 'bg-orange-500' : 'bg-gray-900';

  const toast = document.createElement('div');
  toast.id = 'toast';
  toast.className = `fixed bottom-4 right-4 ${bgClass} text-white px-4 py-2 rounded-lg shadow-lg text-sm z-50 transition-opacity`;
  toast.textContent = message;
  document.body.appendChild(toast);
  setTimeout(() => { toast.style.opacity = '0'; }, 2500);
  setTimeout(() => { toast.remove(); }, 3000);
}

/* ══════════════════════════════════════════════════════════════
   UPLOAD VIEW
   ══════════════════════════════════════════════════════════════ */

function renderUploadView() {
  const fileListHtml = state.files.map((f, i) => `
    <div class="flex items-center justify-between px-3 py-2 bg-gray-100 rounded-md text-sm">
      <div class="flex items-center gap-2 min-w-0">
        ${icon('file-text', 'inline shrink-0 text-gray-500')}
        <span class="truncate">${escapeHtml(f.name)}</span>
        <span class="text-gray-500 shrink-0">(${formatFileSize(f.size)})</span>
      </div>
      <button data-remove="${i}" class="text-gray-400 hover:text-gray-700 ml-2">${icon('x')}</button>
    </div>
  `).join('');

  $app().innerHTML = `
    <div class="max-w-2xl mx-auto space-y-6">
      <div>
        <h1 class="text-2xl font-bold text-gray-900">Change Audit Log Analyzer</h1>
        <p class="text-gray-500 mt-1">
          Upload SAP SuccessFactors Change Audit Report CSV files for analysis.
          Data is processed in your browser and never sent to a server.
        </p>
      </div>

      <div id="dropZone" class="drop-zone card p-12 text-center">
        ${icon('upload', 'inline mx-auto mb-3 text-gray-400')}
        <p class="text-sm font-medium text-gray-700">Drag & drop CSV files here, or click to browse</p>
        <p class="text-xs text-gray-400 mt-1">Up to ${MAX_FILES} files, 50 MB each</p>
        <input id="fileInput" type="file" accept=".csv" multiple class="hidden" />
      </div>

      ${state.files.length > 0 ? `<div class="space-y-2">${fileListHtml}</div>` : ''}

      <button id="analyzeBtn" class="btn btn-primary w-full text-base" ${state.files.length === 0 || state.loading ? 'disabled' : ''}>
        ${state.loading
          ? `${icon('loader', 'inline animate-spin mr-2')} ${escapeHtml(state.progress)}`
          : `${icon('bar-chart', 'inline mr-2')} Analyze${state.files.length > 0 ? ` (${state.files.length} file${state.files.length > 1 ? 's' : ''})` : ''}`
        }
      </button>
    </div>
  `;

  bindUploadEvents();
}

function bindUploadEvents() {
  const dropZone = document.getElementById('dropZone');
  const fileInput = document.getElementById('fileInput');

  dropZone.addEventListener('click', () => fileInput.click());
  dropZone.addEventListener('dragover', (e) => { e.preventDefault(); dropZone.classList.add('drag-over'); });
  dropZone.addEventListener('dragleave', () => dropZone.classList.remove('drag-over'));
  dropZone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropZone.classList.remove('drag-over');
    if (e.dataTransfer.files.length > 0) addFiles(e.dataTransfer.files);
  });

  fileInput.addEventListener('change', (e) => {
    if (e.target.files) addFiles(e.target.files);
    e.target.value = '';
  });

  // Remove file buttons
  document.querySelectorAll('[data-remove]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const idx = parseInt(btn.dataset.remove, 10);
      state.files.splice(idx, 1);
      render();
    });
  });

  // Analyze button
  const analyzeBtn = document.getElementById('analyzeBtn');
  if (analyzeBtn) analyzeBtn.addEventListener('click', analyzeFiles);
}

function addFiles(fileList) {
  const arr = Array.from(fileList).filter(f => f.name.toLowerCase().endsWith('.csv'));
  if (arr.length === 0) {
    showToast('Only CSV files are accepted', 'error');
    return;
  }
  const oversized = arr.filter(f => f.size > MAX_FILE_SIZE);
  if (oversized.length > 0) {
    showToast(`File(s) exceed 50 MB limit: ${oversized.map(f => f.name).join(', ')}`, 'error');
    return;
  }
  state.files = [...state.files, ...arr].slice(0, MAX_FILES);
  render();
}

async function analyzeFiles() {
  if (state.files.length === 0) return;
  state.loading = true;
  state.progress = 'Parsing files...';
  render();

  try {
    const reports = [];
    for (let i = 0; i < state.files.length; i++) {
      state.progress = `Parsing file ${i + 1} of ${state.files.length}...`;
      // Update just the button text without full re-render
      const btn = document.getElementById('analyzeBtn');
      if (btn) btn.innerHTML = `${icon('loader', 'inline animate-spin mr-2')} ${escapeHtml(state.progress)}`;

      const text = await readFileAsText(state.files[i]);
      const report = parseAuditCsv(text, state.files[i].name);
      reports.push(report);
    }

    const totalEntries = reports.reduce((sum, r) => sum + r.total_entries, 0);
    showToast(`Parsed ${totalEntries.toLocaleString()} entries from ${reports.length} file(s)`);

    state.reports = reports;
    state.activeTab = 0;
    state.view = 'dashboard';
    state.changerFilter = null;
    state.subjectSearch = '';
    state.subjectSort = 'count';
    state.subjectPage = 0;
  } catch (err) {
    showToast(`Parse failed: ${err.message}`, 'error');
  } finally {
    state.loading = false;
    state.progress = '';
    render();
  }
}

function readFileAsText(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error(`Failed to read ${file.name}`));
    reader.readAsText(file);
  });
}

/* ══════════════════════════════════════════════════════════════
   DASHBOARD VIEW
   ══════════════════════════════════════════════════════════════ */

function renderDashboardView() {
  const reports = state.reports;
  const report = reports[state.activeTab];

  // Compute derived data
  const uniqueChangers = new Set(report.entries.map(e => e.changed_by_username)).size;
  const timeSpan = report.time_range_start && report.time_range_end
    ? daysBetween(report.time_range_start, report.time_range_end)
    : null;

  const opData = Object.entries(report.operation_breakdown)
    .sort(([, a], [, b]) => b - a)
    .map(([op, count]) => ({
      op, count,
      pct: report.total_entries > 0 ? ((count / report.total_entries) * 100).toFixed(1) : '0',
    }));

  // Filter subjects
  let filteredSubjects = report.subjects;
  if (state.changerFilter) {
    const changerSubjectIds = new Set(
      report.entries
        .filter(e => e.changed_by_username === state.changerFilter)
        .map(e => e.subject_id)
        .filter(Boolean)
    );
    filteredSubjects = filteredSubjects.filter(s => changerSubjectIds.has(s.id));
  }
  if (state.subjectSearch.trim()) {
    const q = state.subjectSearch.toLowerCase();
    filteredSubjects = filteredSubjects.filter(s =>
      s.id.toLowerCase().includes(q) || s.name.toLowerCase().includes(q)
    );
  }
  const sorted = [...filteredSubjects];
  if (state.subjectSort === 'count') sorted.sort((a, b) => b.change_count - a.change_count);
  else if (state.subjectSort === 'name') sorted.sort((a, b) => a.name.localeCompare(b.name));
  else sorted.sort((a, b) => b.last_change.localeCompare(a.last_change));
  filteredSubjects = sorted;

  const totalSubjectPages = Math.ceil(filteredSubjects.length / SUBJECTS_PAGE_SIZE);
  const pagedSubjects = filteredSubjects.slice(
    state.subjectPage * SUBJECTS_PAGE_SIZE,
    (state.subjectPage + 1) * SUBJECTS_PAGE_SIZE
  );

  // Config area groups (optionally filtered by changer)
  let configAreas = report.config_area_groups;
  if (state.changerFilter) {
    const map = new Map();
    for (const e of report.entries) {
      if (e.subject_id || e.changed_by_username !== state.changerFilter) continue;
      const key = `${e.module}||${e.functional_area}`;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          module: e.module,
          functional_area: e.functional_area,
          change_count: 1,
          first_change: e.timestamp,
          last_change: e.timestamp,
        });
      } else {
        existing.change_count++;
        if (e.timestamp < existing.first_change) existing.first_change = e.timestamp;
        if (e.timestamp > existing.last_change) existing.last_change = e.timestamp;
      }
    }
    configAreas = Array.from(map.values()).sort((a, b) => b.change_count - a.change_count);
  }

  // Tab bar
  const tabBarHtml = reports.length > 1 ? `
    <div class="flex gap-1 border-b border-gray-200">
      ${reports.map((r, i) => `
        <button data-tab="${i}" class="px-4 py-2 text-sm font-medium border-b-2 transition-colors
          ${i === state.activeTab
            ? 'border-gray-900 text-gray-900'
            : 'border-transparent text-gray-500 hover:text-gray-700'}">
          ${escapeHtml(r.report_name || `Report ${i + 1}`)}
        </button>
      `).join('')}
    </div>
  ` : '';

  // Operation breakdown bar
  const opBarHtml = report.total_entries > 0 ? `
    <div class="flex h-4 rounded-full overflow-hidden mt-3">
      ${opData.map(({ op, count }) => `
        <div class="${OPERATION_COLORS[op] || 'op-color-default'}" style="width:${(count / report.total_entries) * 100}%"
          title="${escapeHtml(op)}: ${count.toLocaleString()}"></div>
      `).join('')}
    </div>
  ` : '';

  // Subjects table rows
  const subjectRowsHtml = pagedSubjects.map(s => `
    <tr class="clickable" data-subject-id="${escapeHtml(s.id)}">
      <td class="text-sm font-mono">${escapeHtml(s.id)}</td>
      <td class="text-sm font-medium">${escapeHtml(s.name)}</td>
      <td class="text-sm text-right font-medium">${s.change_count.toLocaleString()}</td>
      <td class="text-sm text-gray-500">${formatDateTime(s.first_change)}</td>
      <td class="text-sm text-gray-500">${formatDateTime(s.last_change)}</td>
      <td>
        <div class="flex flex-wrap gap-1">
          ${s.modules.map(m => `<span class="badge badge-outline text-[10px]">${escapeHtml(truncate(m, 20))}</span>`).join('')}
        </div>
      </td>
    </tr>
  `).join('');

  const subjectEmptyHtml = pagedSubjects.length === 0 ? `
    <tr><td colspan="6" class="text-center text-gray-500 py-8">
      ${state.subjectSearch ? 'No subjects match your search' : 'No subjects in this report'}
    </td></tr>
  ` : '';

  // Pagination for subjects
  const subjectPaginationHtml = totalSubjectPages > 1 ? `
    <div class="flex items-center justify-between mt-3 text-sm text-gray-500">
      <span>
        Showing ${state.subjectPage * SUBJECTS_PAGE_SIZE + 1}–${Math.min((state.subjectPage + 1) * SUBJECTS_PAGE_SIZE, filteredSubjects.length)}
        of ${filteredSubjects.length}
      </span>
      <div class="flex gap-1">
        <button class="btn btn-outline text-xs" data-subject-page="prev" ${state.subjectPage === 0 ? 'disabled' : ''}>Prev</button>
        <button class="btn btn-outline text-xs" data-subject-page="next" ${state.subjectPage >= totalSubjectPages - 1 ? 'disabled' : ''}>Next</button>
      </div>
    </div>
  ` : '';

  // Config areas table
  const configAreasHtml = configAreas.length > 0 ? `
    <div class="card p-4">
      <div class="flex items-center gap-3 mb-3">
        <h2 class="text-sm font-semibold text-gray-900">
          ${icon('settings', 'inline mr-1')}
          Configuration Changes
          <span class="font-normal text-gray-500 ml-2">(${configAreas.length} area${configAreas.length !== 1 ? 's' : ''})</span>
        </h2>
        ${state.changerFilter ? `
          <span class="badge badge-outline text-xs">${icon('filter', 'inline mr-1')} Changed by: ${escapeHtml(state.changerFilter)}</span>
        ` : `
          <span class="text-xs text-gray-500">Changes without a specific subject — grouped by module and functional area</span>
        `}
      </div>
      <table class="table">
        <thead><tr>
          <th>Module</th><th>Functional Area</th><th class="text-right">Changes</th><th>First Change</th><th>Last Change</th>
        </tr></thead>
        <tbody>
          ${configAreas.map(g => `
            <tr class="clickable" data-config-area="${escapeHtml(g.module)}||${escapeHtml(g.functional_area)}">
              <td class="text-sm font-medium">${escapeHtml(g.module)}</td>
              <td class="text-sm">${escapeHtml(g.functional_area)}</td>
              <td class="text-sm text-right font-medium">${g.change_count.toLocaleString()}</td>
              <td class="text-sm text-gray-500">${formatDateTime(g.first_change)}</td>
              <td class="text-sm text-gray-500">${formatDateTime(g.last_change)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  ` : '';

  $app().innerHTML = `
    <div class="space-y-6">
      ${tabBarHtml}

      <!-- Header -->
      <div class="flex items-start justify-between">
        <div>
          <div class="flex items-center gap-3">
            <h1 class="text-2xl font-bold text-gray-900">${escapeHtml(report.report_name)}</h1>
            <span class="badge badge-outline text-xs">${escapeHtml(REPORT_TYPE_LABELS[report.report_type] || report.report_type)}</span>
          </div>
          <p class="text-sm text-gray-500 mt-1">
            ${report.time_range_start ? formatDateTime(report.time_range_start) : ''}
            ${report.time_range_start && report.time_range_end ? ' — ' : ''}
            ${report.time_range_end ? formatDateTime(report.time_range_end) : ''}
          </p>
          ${report.parse_warnings.length > 0 ? `
            <p class="text-xs text-orange-600 mt-1">${report.parse_warnings.length} parse warning(s)</p>
          ` : ''}
        </div>
        <div class="flex items-center gap-2">
          <span class="text-xs text-gray-500">Parsed in ${report.parse_time_ms}ms</span>
          <button id="resetBtn" class="btn btn-outline text-xs">${icon('upload', 'inline mr-1')} Upload new</button>
        </div>
      </div>

      <!-- Summary cards -->
      <div class="grid grid-cols-4 gap-4">
        <div class="card p-4">
          <p class="text-xs text-gray-500 font-medium uppercase">Total Changes</p>
          <p class="text-2xl font-bold text-gray-900 mt-1">${report.total_entries.toLocaleString()}</p>
        </div>
        <div class="card p-4">
          <p class="text-xs text-gray-500 font-medium uppercase">Unique Subjects</p>
          <p class="text-2xl font-bold text-gray-900 mt-1">${report.subjects.length.toLocaleString()}</p>
        </div>
        <div class="card p-4">
          <p class="text-xs text-gray-500 font-medium uppercase">Unique Changers</p>
          <p class="text-2xl font-bold text-gray-900 mt-1">${uniqueChangers.toLocaleString()}</p>
        </div>
        <div class="card p-4">
          <p class="text-xs text-gray-500 font-medium uppercase">Time Span</p>
          <p class="text-2xl font-bold text-gray-900 mt-1">${timeSpan ? `${timeSpan} day${timeSpan !== 1 ? 's' : ''}` : '—'}</p>
        </div>
      </div>

      <!-- Operations breakdown -->
      <div class="card p-4">
        <h2 class="text-sm font-semibold text-gray-900 mb-3">Operations Breakdown</h2>
        <div class="flex flex-wrap gap-3">
          ${opData.map(({ op, count, pct }) => `
            <div class="flex items-center gap-2">
              <div class="w-3 h-3 rounded-sm ${OPERATION_COLORS[op] || 'op-color-default'}"></div>
              <span class="text-sm font-medium">${escapeHtml(op)}</span>
              <span class="text-sm text-gray-500">${escapeHtml(operationLabel(op))}</span>
              <span class="text-sm font-semibold">${count.toLocaleString()}</span>
              <span class="text-xs text-gray-500">(${pct}%)</span>
            </div>
          `).join('')}
        </div>
        ${opBarHtml}
      </div>

      <!-- Charts -->
      <div class="grid grid-cols-2 gap-4">
        <div class="card p-4">
          <h2 class="text-sm font-semibold text-gray-900 mb-3">Changes Over Time</h2>
          ${Object.keys(report.changes_by_date).length > 0
            ? '<div style="height:220px"><canvas id="dateChart"></canvas></div>'
            : '<p class="text-sm text-gray-500">No date data available</p>'}
        </div>
        <div class="card p-4">
          <h2 class="text-sm font-semibold text-gray-900 mb-3">Module Breakdown</h2>
          ${Object.keys(report.module_breakdown).length > 0
            ? '<div style="height:220px"><canvas id="moduleChart"></canvas></div>'
            : '<p class="text-sm text-gray-500">No module data</p>'}
        </div>
      </div>

      <!-- Top changers & fields -->
      <div class="grid grid-cols-2 gap-4">
        <!-- Top Changers -->
        <div class="card p-4">
          <h2 class="text-sm font-semibold text-gray-900 mb-3">Top Changers</h2>
          <table class="table">
            <thead><tr><th>Name</th><th>Username</th><th class="text-right">Changes</th></tr></thead>
            <tbody>
              ${report.top_changers.map(c => `
                <tr class="clickable" data-changer="${escapeHtml(c.username)}">
                  <td class="text-sm">
                    ${escapeHtml(c.name)}
                    ${state.changerFilter === c.username ? '<span class="badge badge-outline ml-2 text-xs">filtered</span>' : ''}
                  </td>
                  <td class="text-sm text-gray-500">${escapeHtml(c.username)}</td>
                  <td class="text-sm text-right font-medium">${c.count.toLocaleString()}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
          ${state.changerFilter ? `
            <button id="clearChangerFilter" class="btn btn-ghost mt-2 text-xs">
              ${icon('x', 'inline mr-1')} Clear changer filter
            </button>
          ` : ''}
        </div>

        <!-- Top Changed Fields -->
        <div class="card p-4">
          <h2 class="text-sm font-semibold text-gray-900 mb-3">Top Changed Fields</h2>
          <table class="table">
            <thead><tr><th>Field Name</th><th class="text-right">Count</th><th>Most Common Op</th></tr></thead>
            <tbody>
              ${report.top_changed_fields.map(f => `
                <tr>
                  <td class="text-sm">${escapeHtml(f.field)}</td>
                  <td class="text-sm text-right font-medium">${f.count.toLocaleString()}</td>
                  <td>${operationBadge(f.most_common_operation)}</td>
                </tr>
              `).join('')}
            </tbody>
          </table>
        </div>
      </div>

      <!-- Subjects table -->
      <div class="card p-4">
        <div class="flex items-center justify-between mb-3">
          <div class="flex items-center gap-3">
            <h2 class="text-sm font-semibold text-gray-900">
              ${icon('users', 'inline mr-1')} Subjects
              <span class="font-normal text-gray-500 ml-2">(${filteredSubjects.length.toLocaleString()})</span>
            </h2>
            ${state.changerFilter ? `
              <span class="badge badge-outline text-xs">${icon('filter', 'inline mr-1')} Changed by: ${escapeHtml(state.changerFilter)}</span>
            ` : ''}
          </div>
          <div class="flex items-center gap-2">
            <div class="relative">
              <span class="absolute left-2 top-1/2 -translate-y-1/2 text-gray-400">${icon('search')}</span>
              <input id="subjectSearchInput" type="text" placeholder="Search subjects..." value="${escapeHtml(state.subjectSearch)}"
                class="input pl-7 w-56 text-sm" />
            </div>
            <button id="subjectSortBtn" class="btn btn-ghost text-xs">
              ${icon('arrow-up-down', 'inline mr-1')}
              ${state.subjectSort === 'count' ? 'By count' : state.subjectSort === 'name' ? 'By name' : 'By date'}
            </button>
          </div>
        </div>
        <table class="table" id="subjectsTable">
          <thead><tr>
            <th>Subject ID</th><th>Name</th><th class="text-right">Changes</th><th>First Change</th><th>Last Change</th><th>Modules</th>
          </tr></thead>
          <tbody>${subjectRowsHtml}${subjectEmptyHtml}</tbody>
        </table>
        ${subjectPaginationHtml}
      </div>

      <!-- Config areas -->
      ${configAreasHtml}
    </div>
  `;

  // Create charts after DOM is ready
  createDateChart('dateChart', report.changes_by_date);
  createModuleChart('moduleChart', report.module_breakdown);

  bindDashboardEvents(report, filteredSubjects);
}

function bindDashboardEvents(report, filteredSubjects) {
  // Tab switching
  document.querySelectorAll('[data-tab]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeTab = parseInt(btn.dataset.tab, 10);
      state.subjectPage = 0;
      state.changerFilter = null;
      state.subjectSearch = '';
      render();
    });
  });

  // Reset
  const resetBtn = document.getElementById('resetBtn');
  if (resetBtn) resetBtn.addEventListener('click', () => {
    state.view = 'upload';
    state.reports = null;
    state.activeTab = 0;
    state.drillDown = null;
    render();
  });

  // Changer filter
  document.querySelectorAll('[data-changer]').forEach(row => {
    row.addEventListener('click', () => {
      const uname = row.dataset.changer;
      state.changerFilter = state.changerFilter === uname ? null : uname;
      state.subjectPage = 0;
      render();
    });
  });

  const clearBtn = document.getElementById('clearChangerFilter');
  if (clearBtn) clearBtn.addEventListener('click', () => {
    state.changerFilter = null;
    state.subjectPage = 0;
    render();
  });

  // Subject search
  const searchInput = document.getElementById('subjectSearchInput');
  if (searchInput) {
    searchInput.addEventListener('input', (e) => {
      state.subjectSearch = e.target.value;
      state.subjectPage = 0;
      render();
      // Re-focus input after render
      const newInput = document.getElementById('subjectSearchInput');
      if (newInput) { newInput.focus(); newInput.selectionStart = newInput.selectionEnd = newInput.value.length; }
    });
  }

  // Subject sort
  const sortBtn = document.getElementById('subjectSortBtn');
  if (sortBtn) sortBtn.addEventListener('click', () => {
    state.subjectSort = state.subjectSort === 'count' ? 'name' : state.subjectSort === 'name' ? 'date' : 'count';
    state.subjectPage = 0;
    render();
  });

  // Subject pagination
  document.querySelectorAll('[data-subject-page]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.subjectPage === 'prev') state.subjectPage--;
      else state.subjectPage++;
      render();
    });
  });

  // Subject drill-down
  document.querySelectorAll('[data-subject-id]').forEach(row => {
    row.addEventListener('click', () => {
      const sid = row.dataset.subjectId;
      const subject = filteredSubjects.find(s => s.id === sid) || report.subjects.find(s => s.id === sid);
      if (!subject) return;
      state.drillDown = { kind: 'subject', subject, changerFilter: state.changerFilter };
      state.view = 'timeline';
      resetTimelineState();
      render();
    });
  });

  // Config area drill-down
  document.querySelectorAll('[data-config-area]').forEach(row => {
    row.addEventListener('click', () => {
      const [module, fa] = row.dataset.configArea.split('||');
      const area = report.config_area_groups.find(g => g.module === module && g.functional_area === fa)
        || { module, functional_area: fa, change_count: 0, first_change: '', last_change: '' };
      state.drillDown = { kind: 'config_area', area, changerFilter: state.changerFilter };
      state.view = 'timeline';
      resetTimelineState();
      render();
    });
  });
}

function resetTimelineState() {
  state.moduleFilter = '';
  state.opFilter = '';
  state.fieldSearch = '';
  state.sortOrder = 'newest';
  state.timelinePage = 0;
  state.collapsedGroups = new Set();
  state.expandedValues = new Set();
}

/* ══════════════════════════════════════════════════════════════
   TIMELINE VIEW
   ══════════════════════════════════════════════════════════════ */

function renderTimelineView() {
  const report = state.reports[state.activeTab];
  const target = state.drillDown;
  const isSubject = target.kind === 'subject';
  const subject = isSubject ? target.subject : null;
  const configArea = !isSubject ? target.area : null;
  const initialChangerFilter = target.changerFilter || null;

  // Filter entries for this target
  let targetEntries;
  if (subject) {
    targetEntries = report.entries.filter(e => e.subject_id === subject.id);
  } else {
    targetEntries = report.entries.filter(e =>
      !e.subject_id && e.module === configArea.module && e.functional_area === configArea.functional_area
    );
  }
  if (initialChangerFilter) {
    targetEntries = targetEntries.filter(e => e.changed_by_username === initialChangerFilter);
  }

  // Apply filters
  let filteredEntries = targetEntries;
  if (state.moduleFilter) filteredEntries = filteredEntries.filter(e => e.module === state.moduleFilter);
  if (state.opFilter) filteredEntries = filteredEntries.filter(e => e.operation === state.opFilter);
  if (state.fieldSearch.trim()) {
    const q = state.fieldSearch.toLowerCase();
    filteredEntries = filteredEntries.filter(e => e.field_name.toLowerCase().includes(q));
  }

  // Group into timeline
  let allGroups = groupEntriesForTimeline(filteredEntries);
  if (state.sortOrder === 'oldest') allGroups.reverse();

  const totalPages = Math.ceil(allGroups.length / TIMELINE_PAGE_SIZE);
  const pagedGroups = allGroups.slice(
    state.timelinePage * TIMELINE_PAGE_SIZE,
    (state.timelinePage + 1) * TIMELINE_PAGE_SIZE
  );

  // Unique modules and operations
  const subjectModules = [...new Set(targetEntries.map(e => e.module))].sort();
  const subjectOps = [...new Set(targetEntries.map(e => e.operation))].sort();

  const firstChange = subject ? subject.first_change : configArea.first_change;
  const lastChange = subject ? subject.last_change : configArea.last_change;

  const exportFilename = subject
    ? `audit_timeline_${subject.id}.csv`
    : `audit_timeline_${configArea.module}_${configArea.functional_area}.csv`;

  // Build timeline groups HTML
  const groupsHtml = pagedGroups.map((group, gi) => {
    const isCollapsed = state.collapsedGroups.has(group.key);
    const chevron = isCollapsed ? icon('chevron-right', 'inline text-gray-400') : icon('chevron-down', 'inline text-gray-400');

    const fieldsHtml = !isCollapsed && group.fields.length > 0 ? `
      <div class="border-t border-gray-200">
        <table class="table">
          <thead><tr class="bg-gray-50">
            <th class="text-xs w-1/3">Field</th>
            <th class="text-xs w-1/3">Old Value</th>
            <th class="text-xs w-1/3">New Value</th>
          </tr></thead>
          <tbody>
            ${group.fields.map((f, fi) => {
              const valueId = `${group.key}-${fi}`;
              const isLong = (f.old_value && f.old_value.length > 100) || (f.new_value && f.new_value.length > 100);
              const isExpanded = state.expandedValues.has(valueId);
              const oldDisplay = isLong && !isExpanded
                ? escapeHtml(truncate(f.old_value, 100))
                : (f.old_value ? escapeHtml(f.old_value) : '<span class="italic text-gray-300">(empty)</span>');
              const newDisplay = isLong && !isExpanded
                ? escapeHtml(truncate(f.new_value, 100))
                : (f.new_value ? escapeHtml(f.new_value) : '<span class="italic text-gray-300">(empty)</span>');
              const expandBtn = isLong ? `
                <button data-expand-value="${escapeHtml(valueId)}" class="ml-1 text-blue-600 text-[10px] hover:underline">
                  ${isExpanded ? 'collapse' : 'expand'}
                </button>
              ` : '';
              return `
                <tr>
                  <td class="text-sm font-medium">${escapeHtml(f.field_name)}</td>
                  <td class="text-xs text-gray-500 font-mono break-all">${oldDisplay}</td>
                  <td class="text-xs font-mono break-all">${newDisplay}${expandBtn}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>
    ` : '';

    const connector = gi < pagedGroups.length - 1 ? '<div class="timeline-connector"></div>' : '';

    return `
      <div>
        <div class="card overflow-hidden">
          <button data-toggle-group="${escapeHtml(group.key)}" class="w-full text-left px-4 py-3 hover:bg-gray-50 transition-colors">
            <div class="space-y-1.5">
              <div class="flex items-center gap-2 flex-wrap">
                ${chevron}
                <span class="text-sm font-semibold font-mono">${formatDateTime(group.timestamp)}</span>
                ${operationBadge(group.operation)}
                ${group.fields.length > 0 ? `<span class="text-xs text-gray-500">${group.fields.length} field${group.fields.length !== 1 ? 's' : ''}</span>` : ''}
              </div>
              <div class="flex items-center gap-1.5 ml-6 flex-wrap">
                ${group.module ? `<span class="badge badge-module">${escapeHtml(group.module)}</span>` : ''}
                ${group.functionalArea ? `<span class="text-gray-400">›</span><span class="badge badge-fa">${escapeHtml(group.functionalArea)}</span>` : ''}
                ${group.functionalSubArea ? `<span class="text-gray-400">›</span><span class="badge badge-fsa">${escapeHtml(group.functionalSubArea)}</span>` : ''}
              </div>
              ${group.effectiveStartDate || group.effectiveSequence !== null ? `
                <div class="flex items-center gap-1.5 ml-6 flex-wrap">
                  ${group.effectiveStartDate ? `<span class="badge badge-effective">Effective: ${escapeHtml(group.effectiveStartDate)}</span>` : ''}
                  ${group.effectiveSequence !== null ? `<span class="badge badge-seq">Seq: ${group.effectiveSequence}</span>` : ''}
                </div>
              ` : ''}
              <div class="flex items-center gap-2 ml-6 text-sm text-gray-600">
                <span>Changed by: <span class="font-medium text-gray-900">${escapeHtml(group.changedBy)}</span>
                  ${group.changedByUsername ? `<span class="text-xs ml-1">(${escapeHtml(group.changedByUsername)})</span>` : ''}
                </span>
                ${group.proxyInfo ? `<span class="text-xs italic">${escapeHtml(group.proxyInfo)}</span>` : ''}
              </div>
              ${group.contexts.length > 0 ? `
                <div class="flex items-center gap-2 ml-6 text-xs text-gray-500">
                  ${group.contexts.map((c, ci) => `
                    <span>${escapeHtml(c.key)}: <span class="font-medium">${escapeHtml(c.value)}</span>${ci < group.contexts.length - 1 ? ' ›' : ''}</span>
                  `).join('')}
                </div>
              ` : ''}
            </div>
          </button>
          ${fieldsHtml}
        </div>
        ${connector}
      </div>
    `;
  }).join('');

  const emptyHtml = pagedGroups.length === 0
    ? '<div class="card p-8 text-center text-gray-500">No changes match the current filters</div>'
    : '';

  // Pagination
  const paginationHtml = totalPages > 1 ? `
    <div class="flex items-center justify-between text-sm text-gray-500">
      <span>Page ${state.timelinePage + 1} of ${totalPages}</span>
      <div class="flex gap-1">
        <button class="btn btn-outline text-xs" data-timeline-page="prev" ${state.timelinePage === 0 ? 'disabled' : ''}>Prev</button>
        <button class="btn btn-outline text-xs" data-timeline-page="next" ${state.timelinePage >= totalPages - 1 ? 'disabled' : ''}>Next</button>
      </div>
    </div>
  ` : '';

  $app().innerHTML = `
    <div class="space-y-4">
      <!-- Header -->
      <div class="flex items-start justify-between">
        <div>
          <button id="backBtn" class="btn btn-ghost mb-2 -ml-2 text-sm">
            ${icon('arrow-left', 'inline mr-1')} Back to dashboard
          </button>
          ${subject ? `
            <h1 class="text-xl font-bold text-gray-900">
              ${escapeHtml(subject.name)}
              <span class="font-mono text-base font-normal text-gray-500 ml-2">${escapeHtml(subject.id)}</span>
            </h1>
          ` : `
            <h1 class="text-xl font-bold text-gray-900">
              ${escapeHtml(configArea.module)}
              <span class="text-base font-normal text-gray-500 ml-2">› ${escapeHtml(configArea.functional_area)}</span>
            </h1>
          `}
          <p class="text-sm text-gray-500 mt-0.5">
            ${targetEntries.length.toLocaleString()} total changes ·
            ${firstChange ? formatDateTime(firstChange) : ''} —
            ${lastChange ? formatDateTime(lastChange) : ''}
          </p>
          ${initialChangerFilter ? `
            <span class="badge badge-outline mt-1 text-xs">${icon('filter', 'inline mr-1')} Changed by: ${escapeHtml(initialChangerFilter)}</span>
          ` : ''}
        </div>
        <div class="flex gap-2">
          <button id="copySummaryBtn" class="btn btn-outline text-xs">
            ${icon('clipboard', 'inline mr-1')} Copy summary
          </button>
          <button id="exportCsvBtn" class="btn btn-outline text-xs">
            ${icon('download', 'inline mr-1')} Export CSV
          </button>
        </div>
      </div>

      <!-- Filters -->
      <div class="card p-3">
        <div class="flex items-center gap-3 flex-wrap">
          <div class="flex items-center gap-1.5">
            ${icon('filter', 'inline text-gray-400')}
            <span class="text-xs font-medium text-gray-500">Filters:</span>
          </div>
          <select id="moduleFilterSelect" class="input px-2 text-sm">
            <option value="">All modules</option>
            ${subjectModules.map(m => `<option value="${escapeHtml(m)}" ${state.moduleFilter === m ? 'selected' : ''}>${escapeHtml(m)}</option>`).join('')}
          </select>
          <select id="opFilterSelect" class="input px-2 text-sm">
            <option value="">All operations</option>
            ${subjectOps.map(o => `<option value="${escapeHtml(o)}" ${state.opFilter === o ? 'selected' : ''}>${escapeHtml(o)} (${operationLabel(o)})</option>`).join('')}
          </select>
          <div class="relative">
            <span class="absolute left-2 top-1/2 -translate-y-1/2 text-gray-400">${icon('search')}</span>
            <input id="fieldSearchInput" type="text" placeholder="Search fields..." value="${escapeHtml(state.fieldSearch)}"
              class="input pl-7 w-44 text-sm" />
          </div>
          <div class="ml-auto flex items-center gap-2">
            <button id="sortOrderBtn" class="btn btn-ghost text-xs">
              ${icon('arrow-up-down', 'inline mr-1')}
              ${state.sortOrder === 'newest' ? 'Newest first' : 'Oldest first'}
            </button>
            <button id="expandAllBtn" class="btn btn-ghost text-xs">Expand all</button>
            <button id="collapseAllBtn" class="btn btn-ghost text-xs">Collapse all</button>
          </div>
        </div>
      </div>

      <!-- Count -->
      <p class="text-xs text-gray-500">
        Showing ${Math.min(state.timelinePage * TIMELINE_PAGE_SIZE + 1, allGroups.length)}–${Math.min((state.timelinePage + 1) * TIMELINE_PAGE_SIZE, allGroups.length)}
        of ${allGroups.length} change groups (${filteredEntries.length} entries)
      </p>

      <!-- Timeline -->
      <div class="space-y-3">
        ${groupsHtml}
        ${emptyHtml}
      </div>

      ${paginationHtml}
    </div>
  `;

  bindTimelineEvents(targetEntries, filteredEntries, allGroups, pagedGroups, subject, configArea, exportFilename);
}

function bindTimelineEvents(targetEntries, filteredEntries, allGroups, pagedGroups, subject, configArea, exportFilename) {
  // Back
  document.getElementById('backBtn').addEventListener('click', () => {
    state.view = 'dashboard';
    state.drillDown = null;
    render();
  });

  // Filters
  document.getElementById('moduleFilterSelect').addEventListener('change', (e) => {
    state.moduleFilter = e.target.value;
    state.timelinePage = 0;
    render();
  });
  document.getElementById('opFilterSelect').addEventListener('change', (e) => {
    state.opFilter = e.target.value;
    state.timelinePage = 0;
    render();
  });
  const fieldInput = document.getElementById('fieldSearchInput');
  fieldInput.addEventListener('input', (e) => {
    state.fieldSearch = e.target.value;
    state.timelinePage = 0;
    render();
    const newInput = document.getElementById('fieldSearchInput');
    if (newInput) { newInput.focus(); newInput.selectionStart = newInput.selectionEnd = newInput.value.length; }
  });

  // Sort order
  document.getElementById('sortOrderBtn').addEventListener('click', () => {
    state.sortOrder = state.sortOrder === 'newest' ? 'oldest' : 'newest';
    render();
  });

  // Expand / Collapse all
  document.getElementById('expandAllBtn').addEventListener('click', () => {
    state.collapsedGroups = new Set();
    render();
  });
  document.getElementById('collapseAllBtn').addEventListener('click', () => {
    state.collapsedGroups = new Set(pagedGroups.map(g => g.key));
    render();
  });

  // Toggle individual groups
  document.querySelectorAll('[data-toggle-group]').forEach(btn => {
    btn.addEventListener('click', () => {
      const key = btn.dataset.toggleGroup;
      if (state.collapsedGroups.has(key)) state.collapsedGroups.delete(key);
      else state.collapsedGroups.add(key);
      render();
    });
  });

  // Expand values
  document.querySelectorAll('[data-expand-value]').forEach(btn => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.dataset.expandValue;
      if (state.expandedValues.has(id)) state.expandedValues.delete(id);
      else state.expandedValues.add(id);
      render();
    });
  });

  // Timeline pagination
  document.querySelectorAll('[data-timeline-page]').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.timelinePage === 'prev') state.timelinePage--;
      else state.timelinePage++;
      render();
    });
  });

  // Export CSV
  document.getElementById('exportCsvBtn').addEventListener('click', () => {
    const rows = [
      ['Timestamp', 'Changed By', 'Module', 'Functional Area', 'Operation', 'Effective Date', 'Field', 'Old Value', 'New Value'],
    ];
    for (const e of filteredEntries) {
      rows.push([
        e.timestamp,
        `${e.changed_by_first_name} ${e.changed_by_last_name} (${e.changed_by_username})`.trim(),
        e.module,
        e.functional_area,
        e.operation,
        e.effective_start_date || '',
        e.field_name,
        e.old_value || '',
        e.new_value || '',
      ]);
    }
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n');
    const blob = new Blob([csv], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = exportFilename;
    a.click();
    URL.revokeObjectURL(url);
    showToast('CSV exported');
  });

  // Copy summary
  document.getElementById('copySummaryBtn').addEventListener('click', () => {
    const lines = subject
      ? [
          `Subject: ${subject.name} (${subject.id})`,
          `Total changes: ${targetEntries.length}`,
          `Period: ${subject.first_change} — ${subject.last_change}`,
          `Modules: ${subject.modules.join(', ')}`,
        ]
      : [
          `Area: ${configArea.module} > ${configArea.functional_area}`,
          `Total changes: ${targetEntries.length}`,
          `Period: ${configArea.first_change} — ${configArea.last_change}`,
        ];
    lines.push('', `Filtered: ${filteredEntries.length} entries in ${allGroups.length} change groups`);
    navigator.clipboard.writeText(lines.join('\n'))
      .then(() => showToast('Summary copied to clipboard'))
      .catch(() => showToast('Failed to copy', 'error'));
  });
}

/* ── Init ──────────────────────────────────────────────────── */

document.addEventListener('DOMContentLoaded', render);
