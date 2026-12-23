let lastChartInstance = null;
let chartRange = '4w';
let activeChartMuscle = 'All';

// Chart.js needs actual computed color strings at chart-creation time — it
// doesn't react to CSS custom properties changing later, and Chart.defaults
// gets shadowed by any color set explicitly in a chart's own options (which
// every chart below does, for ticks/grid/tooltip). So each chart pulls its
// colors from here instead of hardcoding dark-mode-only values, which
// otherwise stay unreadable (e.g. neon yellow axis labels) in light mode.
function chartThemeColors() {
  const isLight = document.body.classList.contains('light-mode');
  const css = n => getComputedStyle(document.body).getPropertyValue(n).trim();
  return {
    isLight,
    ink: isLight ? '#0B0B0B' : '#F2F2EA',          // line / bar colour
    stroke: isLight ? '#0B0B0B' : '#000000',        // outline around points & bars
    volt: '#D4FF00',
    lineColor: isLight ? '#0B0B0B' : '#D4FF00',
    fillColor: isLight ? 'rgba(212,255,0,.35)' : 'rgba(212,255,0,.16)',
    axisLabelColor: isLight ? '#8A8A84' : '#8A8A82',
    gridColor: isLight ? '#E6E6E0' : '#2A2A27',
    tooltipBg: isLight ? '#0B0B0B' : '#000000',
    tooltipTitle: '#D4FF00',
    tooltipBody: '#FFFFFF',
    signal: '#FF3B1F',
    go: isLight ? '#0A7F4F' : '#5BE3A0',
    font: css('--body') || 'system-ui, sans-serif',
    mono: css('--mono') || 'monospace'
  };
}

function baseTooltip(tc) {
  return {
    backgroundColor: tc.tooltipBg, titleColor: tc.tooltipTitle, bodyColor: tc.tooltipBody,
    padding: 9, cornerRadius: 8, displayColors: false,
    titleFont: { family: tc.mono, weight: '700' }, bodyFont: { family: tc.font }
  };
}

function renderChart() {
  const canvas = document.getElementById('volumeChart');
  const wrap = canvas?.closest('.cw');
  if (!canvas || !wrap) return;
  const tc = chartThemeColors();

  const volumeChartSkeleton = document.getElementById('volumeChartSkeleton');
  const volumeChartContent = document.getElementById('volumeChartContent');
  if (volumeChartSkeleton) volumeChartSkeleton.style.display = 'none';
  if (volumeChartContent) volumeChartContent.style.display = '';

  const now = new Date();
  let cutoff = new Date(0); // Very old date as a fallback
  
  if (chartRange === '4w') { 
    cutoff = new Date(now); 
    cutoff.setDate(now.getDate() - 28); 
  }
  if (chartRange === '3m') { 
    cutoff = new Date(now); 
    cutoff.setMonth(now.getMonth() - 3); 
  }

  // Convert the calculated cutoff time into a clean YYYY-MM-DD string
  const cutoffStr = getLocalDateString(cutoff);

  // Compare the strings directly! (Super safe and faster)
  const filtered = workouts.filter(w => w.date >= cutoffStr);

  if (chartInstance) { chartInstance.destroy(); chartInstance = null; }
  const existingEmpty = wrap.querySelector('.empty-inline');
  if (existingEmpty) existingEmpty.remove();

  // Rebuild muscle filter tabs from exercises in range
  const allMusclesInRange = [...new Set(
    filtered.flatMap(w => w.exercises.map(e => e.muscle).filter(Boolean))
  )].sort();
  const filterContainer = document.getElementById('chartMuscleFilter');
  if (filterContainer) {
    filterContainer.innerHTML = ['All', ...allMusclesInRange].map(m => `
      <button class="chart-btn chart-muscle-btn ${m === activeChartMuscle ? 'active' : ''}"
        data-m="${escapeAttr(m)}" onclick="setChartMuscle(this.dataset.m, this)">${escapeHtml(m)}</button>
    `).join('');
  }

  // Filter workouts by active muscle (exercise-level)
  const displayData = activeChartMuscle === 'All'
    ? filtered
    : filtered.map(w => ({
        ...w,
        exercises: w.exercises.filter(e => e.muscle === activeChartMuscle)
      })).filter(w => w.exercises.length > 0);

  if (!displayData.length) {
    canvas.style.display = 'none';
    wrap.insertAdjacentHTML('beforeend', '<div class="empty-inline">No data for this period.</div>');
    document.getElementById('chartLegend').innerHTML = '';
    return;
  }
  canvas.style.display = 'block';

  // Unique sorted dates
  const allDates = [...new Set(displayData.map(w => w.date))].sort((a, b) => new Date(a) - new Date(b));

  // Muscle groups from exercises (not sessions)
  const muscleGroups = activeChartMuscle === 'All'
    ? [...new Set(displayData.flatMap(w => w.exercises.map(e => e.muscle || 'Other')))]
    : [activeChartMuscle];

  // Solid, outlined fills (the outline is the theme stroke colour)
  const palette = {
    'Chest':      { bg: '#D4FF00' },
    'Back':       { bg: tc.isLight ? '#0B0B0B' : '#F2F2EA' },
    'Shoulders':  { bg: '#FF3B1F' },
    'Arms':       { bg: tc.isLight ? '#0A7F4F' : '#5BE3A0' },
    'Legs':       { bg: '#7C7C75' },
    'Core':       { bg: '#FFB800' },
    'Full Body':  { bg: '#B9B9B0' },
    'Cardio':     { bg: '#2F6FED' },
    'Other':      { bg: '#D0D0C8' },
  };

  // Volume per muscle group per date — from exercise.muscle
  const datasets = muscleGroups.map(muscle => {
    const c = palette[muscle] || { bg: '#D0D0C8' };
    return {
      label: muscle,
      data: allDates.map(date => {
        const vol = displayData
          .filter(w => w.date === date)
          .reduce((sum, w) => sum + w.exercises
            .filter(e => (e.muscle || 'Other') === muscle)
            .reduce((a, e) => a + e.sets * e.reps * e.weight, 0), 0);
        return vol || null;
      }),
      backgroundColor: c.bg,
      borderColor: tc.stroke,
      borderWidth: 1.5,
      borderRadius: 4,
      stack: 'volume',
    };
  });

  // Legend
  document.getElementById('chartLegend').innerHTML = muscleGroups.map(m => {
    const c = palette[m] || { bg: '#D0D0C8' };
    return `<div class="legend-item"><span class="legend-dot" style="background:${c.bg}"></span>${escapeHtml(m)}</div>`;
  }).join('');

  chartInstance = new Chart(canvas, {
    type: 'bar',
    data: { labels: allDates.map(d => formatDate(d)), datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { ...baseTooltip(tc), callbacks: { label: ctx => `${ctx.dataset.label}: ${Math.round(ctx.raw || 0).toLocaleString()} kg` } }
      },
      scales: {
        x: { stacked: true, grid: { display: false }, ticks: { color: tc.axisLabelColor, maxTicksLimit: 6, maxRotation: 0, font: { family: tc.mono, size: 9 } } },
        y: { stacked: true, grid: { color: tc.gridColor }, border: { display: false }, ticks: { color: tc.axisLabelColor, maxTicksLimit: 5, font: { family: tc.mono, size: 9 }, callback: v => formatCompact(v) } }
      }
    }
  });
}

function setChartMuscle(muscle, btn) {
  activeChartMuscle = muscle;
  document.querySelectorAll('.chart-muscle-btn').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderChart();
}

function setChartRange(range, btn) {
  chartRange = range;
  document.querySelectorAll('.chart-btn:not(.chart-muscle-btn)').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
  renderChart();
}

function renderHeatmap() {
  const container = document.getElementById('volumeHeatmap');
  if (!container) return;

  const skeleton = document.getElementById('heatmapSkeleton');
  const wrap = document.getElementById('heatmapContainer');
  if (skeleton) skeleton.style.display = 'none';
  if (wrap) wrap.style.display = '';

  const now = new Date();
  const heatmapData = {};

  let maxVolume = 0;
  workouts.forEach(w => {
    const vol = w.exercises.reduce((a, e) => a + (e.sets * e.reps * e.weight), 0);
    heatmapData[w.date] = (heatmapData[w.date] || 0) + vol;
    if (vol > maxVolume) maxVolume = vol;
  });

  let html = '';
  for (let w = 0; w < 13; w++) {
    html += '<div class="heatmap-column">';
    for (let d = 0; d < 7; d++) {
      const date = new Date(now);
      const dayOffset = (12 - w) * 7 + (6 - d);
      date.setDate(now.getDate() - dayOffset);
      const dateStr = getLocalDateString(date);
      
      const dailyVol = heatmapData[dateStr] || 0;
      let level = 0;
      let restEntry = null;

      if (dailyVol > 0) {
        const ratio = dailyVol / maxVolume;
        if (ratio < 0.25) level = 1;
        else if (ratio < 0.5) level = 2;
        else if (ratio < 0.75) level = 3;
        else level = 4;
      } else {
        restEntry = restDays.find(r => r.date === dateStr);
        if (restEntry) level = restEntry.restType === 'active' ? 'rest-active' : 'rest';
      }

      const tooltipText = level === 'rest' ? 'Complete Rest 🛋️'
        : level === 'rest-active' ? 'Active Rest 🏃'
        : `${Math.round(dailyVol)}kg`;
      html += `<div class="heatmap-day level-${level}" title="${formatDate(dateStr)}: ${tooltipText}"></div>`;
    }
    html += '</div>';
  }
  container.innerHTML = html;
}

function renderBodyweightChart() {
  const canvas = document.getElementById('bwChart');
  const card = canvas?.closest('.card');
  if (!canvas) return;
  const tc = chartThemeColors();

  const bwSkeleton = document.getElementById('bwSkeleton');
  const bwChartWrap = document.getElementById('bwChartWrap');
  if (bwSkeleton) bwSkeleton.style.display = 'none';

  // Collect bodyweight entries sorted oldest → newest
  const entries = [...recoveryLogs]
    .filter(r => r.bodyweight > 0)
    .sort((a, b) => new Date(a.date) - new Date(b.date));

  if (bwChartInstance) { bwChartInstance.destroy(); bwChartInstance = null; }

  if (!entries.length) {
    if (card) card.style.display = 'none';
    return;
  }
  if (card) card.style.display = '';
  if (bwChartWrap) bwChartWrap.style.display = '';

  const labels = entries.map(r => formatDate(r.date));
  const data   = entries.map(r => r.bodyweight);
  const minBW  = Math.min(...data) - 2;
  const maxBW  = Math.max(...data) + 2;

  bwChartInstance = new Chart(canvas, {
    type: 'line',
    data: {
      labels,
      datasets: [{
        label: 'Bodyweight (kg)',
        data,
        borderColor: tc.lineColor,
        backgroundColor: tc.fillColor,
        borderWidth: 2.5,
        pointBackgroundColor: tc.volt,
        pointBorderColor: tc.stroke,
        pointBorderWidth: 2,
        pointRadius: 3.5,
        pointHoverRadius: 6,
        tension: 0.25,
        fill: true,
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { ...baseTooltip(tc), callbacks: { label: ctx => `${ctx.raw} kg` } }
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: tc.axisLabelColor, maxTicksLimit: 5, maxRotation: 0, font: { family: tc.mono, size: 9 } } },
        y: { min: minBW, max: maxBW, grid: { color: tc.gridColor }, border: { display: false }, ticks: { color: tc.axisLabelColor, maxTicksLimit: 4, font: { family: tc.mono, size: 9 }, callback: v => v + 'kg' } }
      }
    }
  });
}

// Progress hero: the headline number for the exercise picked below.
function renderProgressHero(name, points) {
  const lbl = document.getElementById('progLabel');
  const big = document.getElementById('progBig');
  const fl = document.getElementById('progFootL');
  const fr = document.getElementById('progFootR');
  if (!lbl) return;
  if (!name || !points || !points.length) {
    lbl.textContent = 'Est. 1RM';
    big.textContent = '—';
    fl.textContent = 'Log a workout to see your trend';
    fr.textContent = '';
    return;
  }
  const first = points[0];
  const best = points.reduce((a, b) => b.e1rm > a.e1rm ? b : a);
  lbl.textContent = `${name} · est. 1RM`;
  big.textContent = Math.round(best.e1rm);
  fl.textContent = `${formatShortDate(first.date)}: ${Math.round(first.e1rm)} kg`;

  const pct = first.e1rm > 0 ? Math.round(((best.e1rm - first.e1rm) / first.e1rm) * 100) : 0;
  if (points.length < 2 || pct <= 0) { fr.textContent = ''; return; }
  const days = Math.max(1, Math.round((new Date(best.date + 'T00:00:00') - new Date(first.date + 'T00:00:00')) / 86400000));
  const months = Math.round(days / 30.44);
  const span = months >= 1 ? `${months} month${months === 1 ? '' : 's'}` : `${days} day${days === 1 ? '' : 's'}`;
  fr.textContent = `+${pct}% in ${span}`;
}

function renderStrengthChart() {
  const picker = document.getElementById('strengthExercisePicker');
  const canvas = document.getElementById('strengthChart');
  const card = canvas?.closest('.card');
  if (!canvas || !picker) return;
  const tc = chartThemeColors();

  const strengthSkeleton = document.getElementById('strengthSkeleton');
  const strengthContent = document.getElementById('strengthContent');

  if (!workouts.length) {
    if (strengthSkeleton) strengthSkeleton.style.display = 'none';
    if (strengthChartInstance) { strengthChartInstance.destroy(); strengthChartInstance = null; }
    if (card) card.style.display = 'none';
    renderProgressHero('', []);
    return;
  }
  if (card) card.style.display = '';
  if (strengthSkeleton) strengthSkeleton.style.display = 'none';
  if (strengthContent) strengthContent.style.display = '';

  const wrap = canvas.closest('.cw');
  const existingEmpty = wrap?.querySelector('.empty-inline');
  if (existingEmpty) existingEmpty.remove();

  const name = picker.value;
  const sub = document.getElementById('strengthSub');
  const count = document.getElementById('strengthCount');
  if (strengthChartInstance) { strengthChartInstance.destroy(); strengthChartInstance = null; }

  if (!name) {
    canvas.style.display = 'none';
    if (count) count.textContent = '';
    if (sub) sub.textContent = 'Pick an exercise to see its progress';
    wrap?.insertAdjacentHTML('beforeend', '<div class="empty-inline">Pick an exercise above.</div>');
    renderProgressHero('', []);
    return;
  }

  // Best set (by estimated 1RM) per session
  const points = workouts
    .filter(w => w.exercises.some(e => e.name.toLowerCase() === name.toLowerCase()))
    .map(w => {
      const best = bestSetInWorkout(w, name);
      return { date: w.date, weight: best.weight, reps: best.reps, e1rm: Math.round(calculate1RM(best.weight, best.reps) * 10) / 10 };
    })
    .sort((a, b) => new Date(a.date) - new Date(b.date));

  if (sub) sub.textContent = `Best estimated 1RM each ${name} session`;
  renderProgressHero(name, points);

  if (!points.length) {
    canvas.style.display = 'none';
    if (count) count.textContent = '';
    wrap?.insertAdjacentHTML('beforeend', '<div class="empty-inline">No data for this exercise yet.</div>');
    return;
  }
  canvas.style.display = 'block';
  if (count) count.textContent = `▲ ${points.length} session${points.length === 1 ? '' : 's'}`;

  strengthChartInstance = new Chart(canvas, {
    type: 'line',
    data: {
      labels: points.map(p => formatShortDate(p.date)),
      datasets: [{
        label: name,
        data: points.map(p => p.e1rm),
        borderColor: tc.lineColor,
        backgroundColor: tc.fillColor,
        borderWidth: 2.5,
        tension: 0.25,
        fill: true,
        pointRadius: 3.5,
        pointBackgroundColor: tc.volt,
        pointBorderColor: tc.stroke,
        pointBorderWidth: 2,
        pointHoverRadius: 6
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: { display: false },
        tooltip: {
          ...baseTooltip(tc),
          callbacks: {
            label: ctx => {
              const p = points[ctx.dataIndex];
              return [`Est. 1RM ${p.e1rm} kg`, `Best set ${p.weight} kg × ${p.reps}`];
            }
          }
        }
      },
      scales: {
        x: { grid: { display: false }, ticks: { color: tc.axisLabelColor, maxTicksLimit: 5, maxRotation: 0, font: { family: tc.font, size: 10 } } },
        y: { grid: { color: tc.gridColor }, border: { display: false }, ticks: { color: tc.axisLabelColor, maxTicksLimit: 4, font: { family: tc.font, size: 10 }, callback: v => v + 'kg' } }
      }
    }
  });
}

// Volume of your five most recent sessions; the biggest bar is volt.
function renderLastSessionsChart() {
  const canvas = document.getElementById('lastChart');
  const panel = canvas?.closest('.card');
  if (!canvas) return;
  const tc = chartThemeColors();
  if (lastChartInstance) { lastChartInstance.destroy(); lastChartInstance = null; }

  const recent = [...workouts].sort((a, b) => a.date.localeCompare(b.date)).slice(-5);
  if (!recent.length) { if (panel) panel.style.display = 'none'; return; }
  if (panel) panel.style.display = '';

  const vols = recent.map(workoutVolume);
  const top = Math.max(...vols);
  const sub = document.getElementById('lastSub');
  if (sub) sub.textContent = `Volume per workout, ${formatDateRange(recent[0].date, recent[recent.length - 1].date, '–')}`;

  lastChartInstance = new Chart(canvas, {
    type: 'bar',
    data: {
      labels: recent.map(w => formatShortDate(w.date)),
      datasets: [{
        data: vols,
        backgroundColor: vols.map(v => v === top ? tc.volt : tc.ink),
        borderColor: tc.stroke,
        borderWidth: 2,
        borderRadius: 6,
        borderSkipped: false,
        maxBarThickness: 38
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      scales: {
        x: { grid: { display: false }, ticks: { color: tc.axisLabelColor, font: { family: tc.font, size: 10 } } },
        y: { display: false, beginAtZero: true }
      },
      plugins: {
        legend: { display: false },
        tooltip: { ...baseTooltip(tc), callbacks: { label: i => Math.round(i.raw).toLocaleString() + ' kg' } }
      }
    }
  });
}

function populateStrengthPicker() {
  const picker = document.getElementById('strengthExercisePicker');
  if (!picker) return;
  const counts = {};
  workouts.forEach(w => new Set(w.exercises.map(e => e.name)).forEach(n => { counts[n] = (counts[n] || 0) + 1; }));
  const names = Object.keys(counts).sort((a, b) => a.localeCompare(b));
  let current = picker.value;
  // Default to the lift you've logged most often (ties: alphabetical)
  if (!current || !counts[current]) {
    current = names.slice().sort((a, b) => counts[b] - counts[a] || a.localeCompare(b))[0] || '';
  }
  picker.innerHTML = '<option value="">Pick an exercise…</option>' +
    names.map(n => `<option value="${escapeAttr(n)}">${escapeHtml(n)}</option>`).join('');
  picker.value = current;
}

function renderRadarChart() {
  const canvas = document.getElementById('muscleRadarChart');
  const card = canvas?.closest('.card');
  if (!canvas) return;
  const tc = chartThemeColors();

  const radarSkeleton = document.getElementById('radarSkeleton');
  const radarContainer = document.getElementById('radarContainer');
  if (radarSkeleton) radarSkeleton.style.display = 'none';

  const distribution = { 'Chest': 0, 'Back': 0, 'Shoulders': 0, 'Arms': 0, 'Legs': 0, 'Core': 0 };

  // Count volume (not sessions) per muscle group across all exercises
  workouts.forEach(w => {
    w.exercises.forEach(e => {
      if (e.muscle && distribution[e.muscle] !== undefined) {
        distribution[e.muscle] += e.sets * e.reps * e.weight;
      }
    });
  });

  if (radarInstance) { radarInstance.destroy(); radarInstance = null; }

  const totalVolume = Object.values(distribution).reduce((a, b) => a + b, 0);
  if (!totalVolume) {
    if (card) card.style.display = 'none';
    return;
  }
  if (card) card.style.display = '';
  if (radarContainer) radarContainer.style.display = '';

  radarInstance = new Chart(canvas, {
    type: 'radar',
    data: {
      labels: Object.keys(distribution),
      datasets: [{
        label: 'Volume (kg)',
        data: Object.values(distribution),
        backgroundColor: tc.fillColor,
        borderColor: tc.lineColor,
        pointBackgroundColor: tc.volt,
        pointBorderColor: tc.stroke,
        pointBorderWidth: 2,
        borderWidth: 2.5
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: { ...baseTooltip(tc), callbacks: { label: ctx => `${Math.round(ctx.raw).toLocaleString()} kg` } }
      },
      scales: {
        r: {
          angleLines: { color: tc.gridColor },
          grid: { color: tc.gridColor },
          pointLabels: { color: tc.axisLabelColor, font: { family: tc.mono, size: 10 } },
          ticks: { display: false }
        }
      }
    }
  });
}

function toggleDetailedCharts() {
  const section = document.getElementById('detailedChartsSection');
  const chevron = document.getElementById('detailedChartsChevron');
  if (!section || !chevron) return;

  const willOpen = section.style.display === 'none';
  chevron.classList.toggle('open', willOpen);
  localStorage.setItem('ctrlset_detailed_charts_open', willOpen ? '1' : '0');

  const resizeCharts = () => {
    // Chart.js is generally good about picking up the correct size once its
    // canvas's parent goes from display:none to visible (responsive +
    // ResizeObserver), but force a resize on each existing instance as a
    // safety net in case any of them rendered at 0x0 while hidden.
    chartInstance?.resize();
    bwChartInstance?.resize();
    strengthChartInstance?.resize();
    radarInstance?.resize();
    lastChartInstance?.resize();
  };

  if (willOpen) {
    section.style.display = '';
    resizeCharts();
    // Deliberately not animating height here — this section holds 4
    // Chart.js canvases, and height is a layout-triggering property that
    // would force a reflow of that whole subtree on every frame. A plain
    // opacity/transform fade is cheap (compositor-only) and still gives
    // this section real entrance polish for the first time (previously
    // an instant, unanimated show/hide).
    if (typeof gsap !== 'undefined') {
      gsap.from(section, { opacity: 0, y: -8, duration: 0.3, ease: 'power1.out' });
    }
  } else {
    section.style.display = 'none';
  }
}

// Restores the user's last expand/collapse choice for Detailed Charts.
// Collapsed by default for first-time users (keeps the Progress page
// shorter, with hierarchy: hero -> insights -> overview -> detail).
function initDetailedChartsState() {
  const section = document.getElementById('detailedChartsSection');
  const chevron = document.getElementById('detailedChartsChevron');
  if (!section || !chevron) return;
  const shouldBeOpen = localStorage.getItem('ctrlset_detailed_charts_open') === '1';
  section.style.display = shouldBeOpen ? '' : 'none';
  chevron.classList.toggle('open', shouldBeOpen);
}

function renderStagnationCard() {
  const listEl = document.getElementById('stagnationList');
  const skeleton = document.getElementById('stagnationSkeleton');
  const emptyEl = document.getElementById('stagnationEmpty');
  if (!listEl) return;
  if (skeleton) skeleton.style.display = 'none';

  // Collect every distinct exercise name logged so far
  const namesSeen = new Set();
  workouts.forEach(w => w.exercises.forEach(e => namesSeen.add(e.name)));

  const stagnantList = [];
  namesSeen.forEach(name => {
    // Same "one best set per session" pattern used by predictLoadBlock()
    const historyWorkouts = workouts.filter(w => w.exercises.some(e => e.name.toLowerCase() === name.toLowerCase()));
    if (historyWorkouts.length < 3) return;

    const historyBestSets = historyWorkouts.map(w =>
      w.exercises
        .filter(e => e.name.toLowerCase() === name.toLowerCase())
        .reduce((a, b) => calculate1RM(a.weight, a.reps) >= calculate1RM(b.weight, b.reps) ? a : b)
    );

    if (isStagnant(historyBestSets)) {
      const last = historyBestSets[0];
      const suggestion = Math.floor((last.weight * 0.9) * 2) / 2;
      stagnantList.push({ name, muscle: last.muscle, weight: last.weight, suggestion, sessions: plateauSessions(historyBestSets) });
    }
  });

  const countEl = document.getElementById('stagnationCount');
  if (!stagnantList.length) {
    listEl.innerHTML = '';
    if (countEl) countEl.textContent = '';
    if (emptyEl) emptyEl.style.display = 'block';
    return;
  }
  if (emptyEl) emptyEl.style.display = 'none';
  if (countEl) countEl.textContent = `${stagnantList.length} lift${stagnantList.length === 1 ? '' : 's'}`;

  const limit = stagnationShowAll ? stagnantList.length : 3;
  const hidden = stagnantList.length - Math.min(limit, stagnantList.length);
  listEl.innerHTML = stagnantList.slice(0, limit).map(s => `
    <div class="plat">
      <span><b>${escapeHtml(s.name)}</b> · ${s.weight} kg for ${s.sessions} sessions</span>
      <span class="try">TRY ${s.suggestion}</span>
    </div>
  `).join('') + (stagnantList.length > 3 ? `
    <div class="plat"><span class="more">${hidden > 0 ? `+ ${hidden} more` : ''}</span><span class="all" onclick="toggleStagnationAll()">${stagnationShowAll ? 'SHOW LESS' : 'SEE ALL'} →</span></div>` : '');
}

let stagnationShowAll = false;
function toggleStagnationAll() { stagnationShowAll = !stagnationShowAll; renderStagnationCard(); }

function getMonthBounds(monthOffset) {
  const now = new Date();
  const start = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  const end = new Date(now.getFullYear(), now.getMonth() + monthOffset + 1, 0);
  return { start: getLocalDateString(start), end: getLocalDateString(end) };
}

function computePeriodStats(startDate, endDate) {
  const periodWorkouts = workouts.filter(w => w.date >= startDate && w.date <= endDate);
  const volume = periodWorkouts.reduce((sum, w) =>
    sum + w.exercises.reduce((a, e) => a + e.sets * e.reps * e.weight, 0), 0);

  // PR count within the period: seed max-per-exercise from everything
  // BEFORE the period started, then count new maxes hit during it.
  const priorWorkouts = workouts.filter(w => w.date < startDate).sort((a, b) => new Date(a.date) - new Date(b.date));
  const maxByExercise = {};
  priorWorkouts.forEach(w => {
    w.exercises.forEach(e => {
      const key = e.name.toLowerCase();
      if (!maxByExercise[key] || e.weight > maxByExercise[key]) maxByExercise[key] = e.weight;
    });
  });

  let prCount = 0;
  [...periodWorkouts].sort((a, b) => new Date(a.date) - new Date(b.date)).forEach(w => {
    const bestPerExercise = {};
    w.exercises.forEach(e => {
      const key = e.name.toLowerCase();
      if (!bestPerExercise[key] || e.weight > bestPerExercise[key].weight) bestPerExercise[key] = e;
    });
    Object.entries(bestPerExercise).forEach(([key, e]) => {
      if (!maxByExercise[key] || e.weight > maxByExercise[key]) {
        maxByExercise[key] = e.weight;
        prCount++;
      }
    });
  });

  // Best streak within the period (workouts + rest days, clipped to range)
  const datesInPeriod = new Set();
  periodWorkouts.forEach(w => datesInPeriod.add(w.date));
  restDays.filter(r => r.date >= startDate && r.date <= endDate).forEach(r => datesInPeriod.add(r.date));
  const bestStreak = computeBestStreakFromDates(datesInPeriod);

  return { volume, workoutCount: periodWorkouts.length, prCount, bestStreak };
}

// Same PR-detection logic as computePeriodStats(), but returns the actual
// PR events (exercise, weight, date) instead of just a count — used by the
// Share Progress poster to highlight what was actually hit this month.
function getPRsInPeriod(startDate, endDate) {
  const priorWorkouts = workouts.filter(w => w.date < startDate).sort((a, b) => new Date(a.date) - new Date(b.date));
  const maxByExercise = {};
  priorWorkouts.forEach(w => {
    w.exercises.forEach(e => {
      const key = e.name.toLowerCase();
      if (!maxByExercise[key] || e.weight > maxByExercise[key]) maxByExercise[key] = e.weight;
    });
  });

  const periodWorkouts = workouts.filter(w => w.date >= startDate && w.date <= endDate).sort((a, b) => new Date(a.date) - new Date(b.date));
  const prs = [];
  periodWorkouts.forEach(w => {
    const bestPerExercise = {};
    w.exercises.forEach(e => {
      const key = e.name.toLowerCase();
      if (!bestPerExercise[key] || e.weight > bestPerExercise[key].weight) bestPerExercise[key] = e;
    });
    Object.entries(bestPerExercise).forEach(([key, e]) => {
      if (!maxByExercise[key] || e.weight > maxByExercise[key]) {
        maxByExercise[key] = e.weight;
        prs.push({ name: e.name, muscle: e.muscle, weight: e.weight, date: w.date });
      }
    });
  });
  return prs;
}

function renderPeriodComparison() {
  const listEl = document.getElementById('periodComparisonList');
  const skeleton = document.getElementById('periodComparisonSkeleton');
  if (!listEl) return;
  if (skeleton) skeleton.style.display = 'none';
  listEl.style.display = '';

  const thisMonth = getMonthBounds(0);
  const lastMonth = getMonthBounds(-1);
  const current = computePeriodStats(thisMonth.start, thisMonth.end);
  const previous = computePeriodStats(lastMonth.start, lastMonth.end);

  const rows = [
    { label: 'Volume', suffix: 'kg', current: current.volume, previous: previous.volume },
    { label: 'Workouts', suffix: '', current: current.workoutCount, previous: previous.workoutCount },
    { label: 'PRs Set', suffix: '', current: current.prCount, previous: previous.prCount },
    { label: 'Best Streak', suffix: 'd', current: current.bestStreak, previous: previous.bestStreak }
  ];

  listEl.innerHTML = rows.map(r => {
    const diff = r.current - r.previous;
    const pct = r.previous > 0 ? Math.round((diff / r.previous) * 100) : (r.current > 0 ? 100 : 0);
    const trend = diff === 0 ? 'flat' : (diff > 0 ? 'up' : 'down');
    const arrow = trend === 'flat' ? '→' : (trend === 'up' ? '▲' : '▼');
    const deltaText = trend === 'flat' ? 'Same as last month' : `${arrow} ${Math.abs(pct)}% vs last month`;
    const displayValue = r.suffix === 'kg' ? Math.round(r.current).toLocaleString() : r.current;

    return `
      <div class="period-compare-row">
        <div class="period-compare-label">${r.label}</div>
        <div class="period-compare-value">${displayValue}${r.suffix}</div>
        <div class="period-compare-delta ${trend}">${deltaText}</div>
      </div>`;
  }).join('');
}

function renderProgress() {
  renderAchievements();
  renderPeriodComparison();
  renderPRs();
  renderStagnationCard();
  renderChart();
  renderBodyweightChart();
  populateStrengthPicker();
  renderStrengthChart();
  renderLastSessionsChart();
}