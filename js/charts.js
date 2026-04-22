/**
 * Chart.js wrapper for the Audit Analyzer dashboard.
 * Creates and manages bar chart instances for:
 *   - Changes Over Time (vertical bar)
 *   - Module Breakdown (horizontal bar)
 */

let dateChartInstance = null;
let moduleChartInstance = null;

/** Destroy all chart instances before re-rendering. */
function destroyCharts() {
  if (dateChartInstance) { dateChartInstance.destroy(); dateChartInstance = null; }
  if (moduleChartInstance) { moduleChartInstance.destroy(); moduleChartInstance = null; }
}

/**
 * Create the "Changes Over Time" vertical bar chart.
 * @param {string} canvasId - Canvas element ID
 * @param {Object} changesByDate - { "YYYY-MM-DD": count, ... }
 */
function createDateChart(canvasId, changesByDate) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;

  const entries = Object.entries(changesByDate);
  if (entries.length === 0) return;

  const labels = entries.map(([date]) => {
    const d = new Date(date + 'T00:00:00');
    return `${d.getMonth() + 1}/${d.getDate()}`;
  });
  const data = entries.map(([, count]) => count);

  dateChartInstance = new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: 'hsl(222.2, 47.4%, 11.2%)',
        borderRadius: 2,
      }],
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (items) => {
              const idx = items[0].dataIndex;
              const date = Object.keys(changesByDate)[idx];
              return new Date(date + 'T00:00:00').toLocaleDateString();
            },
            label: (item) => `${item.raw.toLocaleString()} changes`,
          },
        },
      },
      scales: {
        x: {
          ticks: { font: { size: 10 } },
          grid: { display: false },
        },
        y: {
          ticks: { font: { size: 10 } },
          beginAtZero: true,
        },
      },
    },
  });
}

/**
 * Create the "Module Breakdown" horizontal bar chart.
 * @param {string} canvasId - Canvas element ID
 * @param {Object} moduleBreakdown - { module: count, ... } (already sorted)
 */
function createModuleChart(canvasId, moduleBreakdown) {
  const canvas = document.getElementById(canvasId);
  if (!canvas) return;

  const entries = Object.entries(moduleBreakdown).slice(0, 10);
  if (entries.length === 0) return;

  const labels = entries.map(([name]) => {
    return name.length > 25 ? name.slice(0, 25) + '...' : name;
  });
  const data = entries.map(([, count]) => count);
  const colors = entries.map((_, i) => `hsl(${210 + i * 25}, 60%, ${50 + i * 3}%)`);

  moduleChartInstance = new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [{
        data,
        backgroundColor: colors,
        borderRadius: 2,
      }],
    },
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            title: (items) => {
              const idx = items[0].dataIndex;
              return Object.keys(moduleBreakdown)[idx];
            },
            label: (item) => `${item.raw.toLocaleString()} changes`,
          },
        },
      },
      scales: {
        x: {
          ticks: { font: { size: 10 } },
          beginAtZero: true,
        },
        y: {
          ticks: { font: { size: 10 } },
        },
      },
    },
  });
}
