let historyCurrentPage = 1;
let lastHistoryFilterSignature = null;
// 7 cards on a phone; 14 on desktop where the list is a two-column grid
const HISTORY_PAGE_SIZE = (window.matchMedia && window.matchMedia('(min-width: 1100px)').matches) ? 14 : 7;

function onHistoryDateRangeChange() {
  const val = document.getElementById('historyDateRange').value;
  document.getElementById('historyCustomDateRange').style.display = val === 'custom' ? 'flex' : 'none';
  renderHistory();
}

function changeHistoryPage(delta) {
  historyCurrentPage += delta;
  renderHistory();
}

let _historySearchDebounce = null;
function debouncedRenderHistory() {
  // Search re-renders the full (now stagger-animated) list on every
  // keystroke otherwise — debouncing means the list only actually
  // re-renders (and re-animates) once typing pauses, rather than on
  // every character.
  clearTimeout(_historySearchDebounce);
  _historySearchDebounce = setTimeout(renderHistory, 250);
}

function renderHistory() {
  const q = (document.getElementById('searchInput')?.value || '').toLowerCase();
  const muscleFilter = document.getElementById('historyMuscleFilter')?.value || '';
  const sortOrder = document.getElementById('historySortOrder')?.value || 'newest';
  const list = document.getElementById('historyList');
  
  if (!list) return;

  // 0. Resolve the date range filter (presets or custom From/To)
  const dateRangeVal = document.getElementById('historyDateRange')?.value || 'all';
  let dateFrom = null, dateTo = null;
  if (dateRangeVal === 'custom') {
    dateFrom = document.getElementById('historyDateFrom')?.value || null;
    dateTo = document.getElementById('historyDateTo')?.value || null;
  } else if (dateRangeVal !== 'all') {
    const from = new Date();
    from.setDate(from.getDate() - parseInt(dateRangeVal, 10));
    dateFrom = getLocalDateString(from);
  }
  const inDateRange = (dateStr) => (!dateFrom || dateStr >= dateFrom) && (!dateTo || dateStr <= dateTo);

  // Reset to page 1 whenever the filter criteria actually change (search,
  // muscle, sort, date range) — but NOT on every re-render, so paging
  // controls and other actions (delete/undo, sync, etc.) don't bounce the
  // user back to page 1 unnecessarily.
  const filterSignature = JSON.stringify([q, muscleFilter, sortOrder, dateRangeVal, dateFrom, dateTo]);
  if (filterSignature !== lastHistoryFilterSignature) {
    historyCurrentPage = 1;
    lastHistoryFilterSignature = filterSignature;
  }

  // 1. Filter Workouts
  let filteredWorkouts = workouts.filter(w =>
    (w.name.toLowerCase().includes(q) ||
    w.exercises.some(e => e.name.toLowerCase().includes(q)) ||
    w.exercises.some(e => (e.muscle || '').toLowerCase().includes(q))) &&
    (!muscleFilter || w.exercises.some(e => e.muscle === muscleFilter)) &&
    inDateRange(w.date)
  ).map(w => ({ type: 'workout', data: w }));

  // 2. Filter Rest Days (Hide them if a specific muscle filter is applied, but keep them for search)
  let filteredRestDays = [];
  if (!muscleFilter && (!q || 'rest day'.includes(q) || 'active rest'.includes(q) || 'cardio'.includes(q))) {
    filteredRestDays = restDays.filter(r => inDateRange(r.date)).map(r => ({ type: 'rest', date: r.date, restType: r.restType || 'complete' }));
  }

  // 3. Combine and Sort
  let combined = [...filteredWorkouts, ...filteredRestDays];
  
  if (sortOrder === 'oldest') {
    combined.sort((a, b) => new Date(a.type === 'rest' ? a.date : a.data.date) - new Date(b.type === 'rest' ? b.date : b.data.date));
  } else if (sortOrder === 'volume') {
    combined.sort((a, b) => {
      const va = a.type === 'rest' ? -1 : a.data.exercises.reduce((s, e) => s + e.sets * e.reps * e.weight, 0);
      const vb = b.type === 'rest' ? -1 : b.data.exercises.reduce((s, e) => s + e.sets * e.reps * e.weight, 0);
      return vb - va; // Rest days get pushed to the bottom
    });
  } else {
    // Default: Newest first
    combined.sort((a, b) => new Date(b.type === 'rest' ? b.date : b.data.date) - new Date(a.type === 'rest' ? a.date : a.data.date));
  }

  // --- EMPTY STATE ---
  if (!combined.length) {
    const isTotallyEmpty = workouts.length === 0;
    list.innerHTML = `
      <div class="empty-state">
        <div class="eico">0</div>
        <h3>The CtrlSet awaits</h3>
        <p>${isTotallyEmpty
          ? 'No workouts logged yet. Pick a routine on the Log tab and hit Start to begin.'
          : 'No activity matches your current filters or search.'}</p>
      </div>`;
    return;
  }

  // 3.5 Paginate — caps how many entries render at once.
  const totalPages = Math.max(1, Math.ceil(combined.length / HISTORY_PAGE_SIZE));
  if (historyCurrentPage > totalPages) historyCurrentPage = totalPages;
  if (historyCurrentPage < 1) historyCurrentPage = 1;
  const pageItems = combined.slice((historyCurrentPage - 1) * HISTORY_PAGE_SIZE, historyCurrentPage * HISTORY_PAGE_SIZE);

  // Weekly totals (Monday-based) across every matching workout, not just this page
  const itemDate = it => (it.type === 'rest' ? it.date : it.data.date);
  const weekOf = dateStr => getWeekStartStr(new Date(dateStr + 'T00:00:00'));
  const weekStats = {};
  filteredWorkouts.forEach(it => {
    const k = weekOf(it.data.date);
    if (!weekStats[k]) weekStats[k] = { vol: 0, n: 0 };
    weekStats[k].vol += workoutVolume(it.data);
    weekStats[k].n++;
  });

  // Chronological workout number, for milestone badges
  const chrono = [...workouts].sort((a, b) => a.date.localeCompare(b.date));
  const numberById = {};
  chrono.forEach((w, i) => { numberById[w.id] = i + 1; });
  const ordinal = n => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
  const isMilestone = n => n === 1 || n === 10 || n === 25 || (n >= 50 && n % 50 === 0);

  const groupByWeek = sortOrder !== 'volume';
  let lastWeekKey = null;

  const itemsHtml = pageItems.map(item => {
    let headerHtml = '';
    if (groupByWeek) {
      const wk = weekOf(itemDate(item));
      if (wk !== lastWeekKey) {
        lastWeekKey = wk;
        const start = new Date(wk + 'T00:00:00');
        const end = new Date(start); end.setDate(start.getDate() + 6);
        const st = weekStats[wk];
        headerHtml = `<div class="wk"><b>${formatDateRange(wk, getLocalDateString(end))}</b><span>${st ? `${Math.round(st.vol).toLocaleString()} kg · ${st.n} session${st.n === 1 ? '' : 's'}` : ''}</span></div>`;
      }
    }

    // ── REST DAY ──
    if (item.type === 'rest') {
      const isActive = item.restType === 'active';
      const d = new Date(item.date + 'T00:00:00');
      const label = `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${d.getDate()} · ${isActive ? 'Active rest' : 'Complete rest'}`;
      return `${headerHtml}
      <div class="restrow${isActive ? ' active-rest' : ''}">
        <span>${label}</span>
        <span class="acts">
          <button onclick="toggleRestDayType('${item.date}')" title="Switch to ${isActive ? 'Complete' : 'Active'} rest" aria-label="Switch rest type">↺</button>
          <button onclick="removeRestDay('${item.date}')" title="Delete rest day" aria-label="Delete rest day">✕</button>
        </span>
      </div>`;
    }

    // ── WORKOUT ──
    const w = item.data;
    const vol = workoutVolume(w);
    const density = w.duration ? (vol / w.duration).toFixed(1) : 0;
    const names = [...new Set(w.exercises.map(e => e.name))].map(escapeHtml).join(' · ');
    const muscles = [...new Set(w.exercises.map(e => e.muscle).filter(Boolean))]
      .slice(0, 2).map(m => escapeHtml(m === 'Shoulders' ? 'Delts' : m)).join(' · ');
    const d = new Date(w.date + 'T00:00:00');
    const num = numberById[w.id];

    return `${headerHtml}
    <div class="workout-entry-wrap">
      <div class="swipe-delete-bg">Delete ✕</div>
      <div class="workout-entry" id="we-${w.id}" onclick="openViewWorkout('${w.id}')">
        <div class="dt"><b>${d.getDate()}</b><small>${d.toLocaleDateString('en-US', { month: 'short' }).toUpperCase()}</small></div>
        <div class="bd">
          <div class="ttl"><b>${escapeHtml(w.name)}</b>${muscles ? `<span class="tag">${muscles}</span>` : ''}</div>
          <div class="mt">
            ${w.duration ? `<span>${w.duration} min</span>` : ''}
            <span><em>${Math.round(vol).toLocaleString()} kg</em></span>
            ${density ? `<span>${density}/min</span>` : ''}
            ${isMilestone(num) ? `<span>🏅 ${ordinal(num)} workout</span>` : ''}
          </div>
          <div class="ls">${names}</div>
        </div>
      </div>
    </div>`;
  }).join('');

  const paginationHtml = totalPages > 1 ? `
    <div class="history-pagination">
      <button class="history-page-btn" onclick="changeHistoryPage(-1)" ${historyCurrentPage <= 1 ? 'disabled' : ''}>‹ Prev</button>
      <span class="history-page-indicator">Page ${historyCurrentPage} of ${totalPages}</span>
      <button class="history-page-btn" onclick="changeHistoryPage(1)" ${historyCurrentPage >= totalPages ? 'disabled' : ''}>Next ›</button>
    </div>
  ` : '';

  list.innerHTML = itemsHtml + paginationHtml;

  if (typeof gsap !== 'undefined') {
    gsap.from(list.querySelectorAll('.restrow, .workout-entry-wrap'), {
      opacity: 0, y: 10, duration: 0.3, ease: 'power1.out', stagger: 0.04
    });
  }

  // Re-attach swipe-to-delete for the workouts currently on this page
  pageItems.forEach(item => {
    if (item.type === 'workout') {
      const el = document.getElementById('we-' + item.data.id);
      if (el) attachSwipeDelete(el, item.data.id);
    }
  });
}

// --- HELPER TO SHOW SKELETONS DURING CLOUD SYNC ---
function showHistorySkeletons() {
  const container = document.getElementById('historyList');
  if (container) {
    container.innerHTML = `
      <div class="skeleton"></div>
      <div class="skeleton"></div>
      <div class="skeleton"></div>
    `;
  }
}

function renderRecoveryHistory() {
  const card = document.getElementById('recoveryHistoryCard');
  const list = document.getElementById('recoveryHistoryList');
  if (!list) return;
  const sorted = [...recoveryLogs].sort((a, b) => new Date(b.date) - new Date(a.date));
  if (card) card.style.display = '';
  if (!sorted.length) {
    list.innerHTML = '<div class="empty-inline">No check-ins yet. Log sleep, protein or bodyweight on the Log tab.</div>';
    return;
  }
  list.innerHTML = sorted.map(r => `
    <div class="rec-item">
      <div>
        <div class="rec-date">${formatDate(r.date)}</div>
        <div class="rec-chips">
          ${r.sleep ? `<span class="mini">Sleep ${r.sleep}h</span>` : ''}
          ${r.protein ? `<span class="mini">Protein ${r.protein}g</span>` : ''}
          ${r.bodyweight ? `<span class="mini">BW ${r.bodyweight}kg</span>` : ''}
          ${r.zinc ? `<span class="mini ok">Zinc</span>` : ''}
          ${r.creatine ? `<span class="mini ok">Creatine</span>` : ''}
          ${r.soreness ? `<span class="mini">Soreness ${r.soreness}/10</span>` : ''}
        </div>
      </div>
      <div class="acts">
        <button class="tag" onclick="openEditRecovery('${r.date}')">Edit</button>
        <button class="tag del" onclick="removeRecoveryLog('${r.date}')" aria-label="Delete check-in">Delete</button>
      </div>
    </div>
  `).join('');
}

let prShowAll = false;
function togglePRAll() { prShowAll = !prShowAll; renderPRs(); }

function renderPRs() {
  const prSkeleton = document.getElementById('prSkeleton');
  const prContent = document.getElementById('prContent');
  if (prSkeleton) prSkeleton.style.display = 'none';
  if (prContent) prContent.style.display = '';

  // PRs map: exercise name → heaviest entry (with its est. 1RM), ranked by est. 1RM
  const prs = {};
  workouts.forEach(w => {
    w.exercises.forEach(e => {
      if (!e.name) return;
      const key = e.name.toLowerCase();
      if (!prs[key] || e.weight > prs[key].weight) {
        prs[key] = { name: e.name, weight: e.weight, sets: e.sets, reps: e.reps, date: w.date, muscle: e.muscle || 'Other' };
      }
    });
  });

  const allEntries = Object.values(prs)
    .map(p => ({ ...p, rm: Math.round(calculate1RM(p.weight, p.reps)) }))
    .sort((a, b) => b.rm - a.rm);
  const grid = document.getElementById('prGrid');
  const tabsEl = document.getElementById('prMuscleTabs');

  if (!allEntries.length) {
    tabsEl.innerHTML = '';
    grid.innerHTML = `<div class="empty-inline">Log workouts to see your PRs.</div>`;
    return;
  }

  const muscles = ['All', ...new Set(allEntries.map(e => e.muscle))];
  if (!muscles.includes(activePRMuscle)) activePRMuscle = 'All';
  tabsEl.innerHTML = muscles.length > 2 ? muscles.map(m => `
    <button class="chip ${m === activePRMuscle ? 'on' : ''}" data-m="${escapeAttr(m)}" onclick="setPRMuscle(this.dataset.m)">${escapeHtml(m)}</button>
  `).join('') : '';

  const filtered = activePRMuscle === 'All' ? allEntries : allEntries.filter(e => e.muscle === activePRMuscle);
  const limit = prShowAll ? 30 : 5;
  const rows = filtered.slice(0, limit).map(pr => `
    <div class="pr"><b>${escapeHtml(pr.name)}</b><small>${pr.weight} kg × ${pr.reps} · ${formatShortDate(pr.date)}</small><div class="v">${pr.rm}<i> kg</i></div></div>`).join('');
  const hidden = filtered.length - Math.min(filtered.length, limit);
  const more = (hidden > 0 || (prShowAll && filtered.length > 5))
    ? `<div class="plat"><span class="more">${hidden > 0 ? `+ ${hidden} more` : ''}</span><span class="all" onclick="togglePRAll()">${prShowAll ? 'SHOW LESS' : 'SEE ALL'} →</span></div>` : '';
  grid.innerHTML = rows + more;
}

function setPRMuscle(muscle) {
  activePRMuscle = muscle;
  renderPRs();
}

let activePRMuscle = 'All';

// Rule-based readiness check — deliberately simple and explainable (each
// flag has a plain-language reason shown to the user) rather than a
// black-box numeric score. Combines the most recent recovery log (sleep,
// soreness) with how many consecutive days you've trained without a break.
function computeReadiness() {
  const todayStr = getLocalDateString();
  const reasons = [];
  let flags = 0;    // significant concerns
  let cautions = 0; // minor concerns

  // 1. Most recent recovery log, only if logged today or yesterday —
  // older data isn't a reliable signal for "how am I today".
  const recentLogs = [...recoveryLogs].sort((a, b) => new Date(b.date) - new Date(a.date));
  const latestLog = recentLogs[0];
  const daysSinceLog = latestLog ? Math.round((new Date(todayStr) - new Date(latestLog.date)) / 86400000) : null;
  const hasRecentLog = !!latestLog && daysSinceLog !== null && daysSinceLog <= 1;

  if (hasRecentLog) {
    if (latestLog.sleep > 0) {
      if (latestLog.sleep < 6) { flags++; reasons.push(`Only ${latestLog.sleep}h sleep logged`); }
      else if (latestLog.sleep < 7) { cautions++; reasons.push(`${latestLog.sleep}h sleep — a bit short`); }
    }
    if (latestLog.soreness >= 7) { flags++; reasons.push(`High soreness logged (${latestLog.soreness}/10)`); }
    else if (latestLog.soreness >= 5) { cautions++; reasons.push(`Moderate soreness logged (${latestLog.soreness}/10)`); }
  }

  // 2. Consecutive training days ending today or yesterday (a workout
  // today doesn't exist yet when this runs on page load, so start from
  // yesterday if today has no entry).
  const workoutDates = new Set(workouts.map(w => w.date));
  let consecutive = 0;
  const cursor = new Date(todayStr + 'T00:00:00');
  if (!workoutDates.has(getLocalDateString(cursor))) cursor.setDate(cursor.getDate() - 1);
  while (workoutDates.has(getLocalDateString(cursor))) {
    consecutive++;
    cursor.setDate(cursor.getDate() - 1);
  }
  if (consecutive >= 5) { flags++; reasons.push(`${consecutive} training days in a row without rest`); }
  else if (consecutive >= 3) { cautions++; reasons.push(`${consecutive} training days in a row`); }

  const hasSignal = hasRecentLog || consecutive > 0;
  const score = flags * 2 + cautions;
  const level = score >= 3 ? 'fatigued' : (score >= 1 ? 'moderate' : 'fresh');

  return { level, reasons, hasSignal };
}

function renderReadinessCard() {
  const card = document.getElementById('readinessCard');
  const label = document.getElementById('readinessLabel');
  const reasonsEl = document.getElementById('readinessReasons');
  if (!card) return;

  const { level, reasons, hasSignal } = computeReadiness();

  // Not enough data yet (brand-new user, or no recent recovery/training
  // signal at all) — stay quiet rather than show a meaningless card.
  if (!hasSignal) { card.style.display = 'none'; return; }

  card.style.display = 'flex';
  card.classList.remove('fresh', 'moderate', 'fatigued');
  card.classList.add(level);

  const copy = {
    fresh: 'Ready to train.',
    moderate: 'Listen to your body.',
    fatigued: 'Consider a lighter session or rest.'
  }[level];

  label.textContent = level.toUpperCase();
  reasonsEl.textContent = reasons.length ? `${copy} ${reasons.join(' · ')}` : `${copy} No concerns detected.`;
}

// "Days since your last session" strip (Log tab)
function renderSessionAlert() {
  const el = document.getElementById('sessionAlert');
  if (!el) return;
  const last = workouts[0];
  if (!last) { el.style.display = 'none'; return; }
  const days = Math.round((new Date(getLocalDateString() + 'T00:00:00') - new Date(last.date + 'T00:00:00')) / 86400000);
  if (days < 3) { el.style.display = 'none'; return; }
  document.getElementById('sessionAlertBadge').textContent = `${days} DAYS`;
  document.getElementById('sessionAlertText').textContent =
    `since your last session (${last.name}, ${formatShortDate(last.date)}).${days >= 14 ? ' Start light today.' : ''}`;
  el.style.display = 'flex';
}

// Footnote under the check-in tiles + prefill from today's log
function updateCheckinNote() {
  const note = document.getElementById('checkinNote');
  if (!note) return;
  const sorted = [...recoveryLogs].sort((a, b) => new Date(b.date) - new Date(a.date));
  const latest = sorted[0];
  note.textContent = latest
    ? `Last check-in ${formatShortDate(latest.date)}. Logging one a day turns on your readiness score.`
    : 'Logging one a day turns on your readiness score.';

  const bw = document.getElementById('rBodyweight');
  const latestBW = sorted.find(r => r.bodyweight > 0);
  if (bw && latestBW) bw.placeholder = String(latestBW.bodyweight);

  // If today already has a log and the tiles are untouched, show it for editing
  const todayLog = recoveryLogs.find(r => r.date === getLocalDateString());
  const ids = ['rSleep', 'rProtein', 'rBodyweight'];
  if (todayLog && ids.every(id => !document.getElementById(id).value)) {
    if (todayLog.sleep) document.getElementById('rSleep').value = todayLog.sleep;
    if (todayLog.protein) document.getElementById('rProtein').value = todayLog.protein;
    if (todayLog.bodyweight) document.getElementById('rBodyweight').value = todayLog.bodyweight;
    document.getElementById('rZinc').checked = !!todayLog.zinc;
    document.getElementById('rCreatine').checked = !!todayLog.creatine;
    if (todayLog.soreness) {
      document.getElementById('rSoreness').value = todayLog.soreness;
      document.getElementById('sorenessVal').textContent = todayLog.soreness;
    }
  }
}

function checkRecoveryReminder() {
  updateCheckinNote();
  if (typeof scheduleCoach === 'function') scheduleCoach();
  const banner = document.getElementById('recoveryReminderBanner');
  const textEl = document.getElementById('recoveryReminderText');
  if (!banner || !textEl) return;

  const todayStr = getLocalDateString();
  const dismissedFor = localStorage.getItem('ctrlset_recovery_reminder_dismissed');
  if (dismissedFor === todayStr) {
    banner.style.display = 'none';
    return;
  }

  const latest = [...recoveryLogs].sort((a, b) => new Date(b.date) - new Date(a.date))[0];

  if (!latest) {
    // Never logged recovery at all — only nudge once the user has at least
    // one workout, so brand-new users aren't hit with this on their first visit.
    if (!workouts.length) { banner.style.display = 'none'; return; }
    textEl.textContent = "You haven't logged any recovery data yet. Tap to start tracking sleep, protein and more.";
    banner.style.display = 'flex';
    return;
  }

  const daysSince = Math.round((new Date(todayStr) - new Date(latest.date)) / 86400000);
  if (daysSince <= 0) {
    banner.style.display = 'none';
    return;
  }

  textEl.textContent = daysSince === 1
    ? "You haven't logged recovery today. Keep the streak going."
    : `You haven't logged recovery in ${daysSince} days. Tap to catch up.`;
  banner.style.display = 'flex';
}

function scrollToRecoveryForm(e) {
  if (e && e.target.classList.contains('recovery-reminder-dismiss')) return;
  const card = document.getElementById('recoveryFormCard');
  if (!card) return;
  card.scrollIntoView({ behavior: 'smooth', block: 'center' });
  card.classList.remove('recovery-form-highlight');
  void card.offsetWidth; // restart animation if triggered again
  card.classList.add('recovery-form-highlight');
}

function dismissRecoveryReminder(e) {
  if (e) e.stopPropagation();
  localStorage.setItem('ctrlset_recovery_reminder_dismissed', getLocalDateString());
  const banner = document.getElementById('recoveryReminderBanner');
  if (banner) banner.style.display = 'none';
}

function renderNutritionInsights() {
  const statsContainer = document.getElementById('nutritionStats');
  const heatmapContainer = document.getElementById('stackHeatmap');
  if (!statsContainer || !heatmapContainer) return;

  const last7Days = [];
  for (let i = 6; i >= 0; i--) {
    const d = new Date();
    d.setDate(d.getDate() - i);
    last7Days.push(getLocalDateString(d));
  }

  // Calculate Totals
  const totalProtein = recoveryLogs.reduce((sum, r) => sum + (r.protein || 0), 0);
  const zincDays = recoveryLogs.filter(r => r.zinc).length;
  const creatineDays = recoveryLogs.filter(r => r.creatine).length;

  // Latest bodyweight
  const latestBW = [...recoveryLogs]
    .filter(r => r.bodyweight > 0)
    .sort((a, b) => new Date(b.date) - new Date(a.date))[0];

  // Calculate Protein Streak (days with > 0g protein)
  let proteinStreak = 0;
  const sortedLogs = [...recoveryLogs].sort((a, b) => new Date(b.date) - new Date(a.date));
  for (let log of sortedLogs) {
    if (log.protein > 0) proteinStreak++;
    else break;
  }

  statsContainer.innerHTML = `
    <div class="nutrient-card">
      <span class="streak-badge">STRK ${proteinStreak}d</span>
      <div class="nutrient-count">${totalProtein.toLocaleString()}g</div>
      <div class="nutrient-label">Protein logged</div>
    </div>
    <div class="nutrient-card">
      <div class="nutrient-count">${zincDays}</div>
      <div class="nutrient-label">Days zinc</div>
    </div>
    <div class="nutrient-card">
      <div class="nutrient-count">${creatineDays}</div>
      <div class="nutrient-label">Days creatine</div>
    </div>
    <div class="nutrient-card">
      <div class="nutrient-count">${latestBW ? latestBW.bodyweight + 'kg' : '—'}</div>
      <div class="nutrient-label">Latest bodyweight</div>
    </div>
  `;

  // 7-day supplement/protein strip
  heatmapContainer.innerHTML = last7Days.map(date => {
    const log = recoveryLogs.find(r => r.date === date);
    const active = log && (log.zinc || log.creatine || log.protein > 0);
    return `<i class="${active ? 'on' : ''}" title="${date}"></i>`;
  }).join('');
}

function peekHistoryBlock(bid) {
  document.querySelectorAll('.peek-popover').forEach(p => p.remove());
  const block = document.getElementById('exb-' + bid);
  if (!block) return;
  const name = block.querySelector('[data-field="name"]').value.trim();
  if (!name) return toast('Enter an exercise name first');

  const history = workouts
    .filter(w => w.exercises.some(e => e.name.toLowerCase() === name.toLowerCase()))
    .slice(0, 5)
    .map(w => {
      // THE FIX:
      const best = w.exercises
        .filter(e => e.name.toLowerCase() === name.toLowerCase())
        .reduce((a, b) => calculate1RM(a.weight, a.reps) >= calculate1RM(b.weight, b.reps) ? a : b);
      return { date: w.date, sets: best.sets, reps: best.reps, weight: best.weight };
    });

  const popover = document.createElement('div');
  popover.className = 'peek-popover';

  if (!history.length) {
    popover.innerHTML = `<div class="peek-popover-title">${escapeHtml(name)}</div><div class="peek-popover-empty">No history yet</div>`;
  } else {
    const prWeight = Math.max(...history.map(h => h.weight));
    popover.innerHTML = `
      <div class="peek-popover-title">Last ${history.length} · ${escapeHtml(name)}</div>
      <table>
        ${history.map(h => `<tr${h.weight === prWeight ? ' class="peek-pr"' : ''}>
          <td>${formatDate(h.date)}</td>
          <td>${h.sets}×${h.reps} @ <strong>${h.weight}kg</strong>${h.weight === prWeight ? ' PR' : ''}</td>
        </tr>`).join('')}
      </table>`;
  }

  const closeHandler = (e) => { if (!popover.contains(e.target)) { popover.remove(); document.removeEventListener('click', closeHandler, true); } };
  setTimeout(() => document.addEventListener('click', closeHandler, true), 0);

  const wrapper = block.querySelector('.name-wrapper');
  wrapper.style.position = 'relative';
  wrapper.appendChild(popover);
}

function peekHistory(id) {
  // Close any open popovers first
  document.querySelectorAll('.peek-popover').forEach(p => p.remove());

  const nameInput = document.querySelector(`#ex-${id} [data-field="name"]`);
  const name = nameInput?.value.trim();
  if (!name) return toast("Enter an exercise name first");

  const history = workouts
    .filter(w => w.exercises.some(e => e.name.toLowerCase() === name.toLowerCase()))
    .slice(0, 5)
    .map(w => {
      // THE FIX:
      const best = w.exercises
        .filter(e => e.name.toLowerCase() === name.toLowerCase())
        .reduce((a, b) => calculate1RM(a.weight, a.reps) >= calculate1RM(b.weight, b.reps) ? a : b);
      return { date: w.date, sets: best.sets, reps: best.reps, weight: best.weight };
    });

  const popover = document.createElement('div');
  popover.className = 'peek-popover';

  if (!history.length) {
    popover.innerHTML = `<div class="peek-popover-title">${escapeHtml(name)}</div><div class="peek-popover-empty">No history yet</div>`;
  } else {
    // Find the PR weight across all history
    const prWeight = Math.max(...history.map(h => h.weight));
    popover.innerHTML = `
      <div class="peek-popover-title">Last ${history.length} · ${escapeHtml(name)}</div>
      <table>
        ${history.map(h => `<tr${h.weight === prWeight ? ' class="peek-pr"' : ''}>
          <td>${formatDate(h.date)}</td>
          <td>${h.sets}×${h.reps} @ <strong>${h.weight}kg</strong>${h.weight === prWeight ? ' PR' : ''}</td>
        </tr>`).join('')}
      </table>`;
  }

  // Close on outside click
  const closeHandler = (e) => { if (!popover.contains(e.target)) { popover.remove(); document.removeEventListener('click', closeHandler, true); } };
  setTimeout(() => document.addEventListener('click', closeHandler, true), 0);

  const wrapper = document.getElementById('ex-' + id).querySelector('.name-wrapper');
  wrapper.style.position = 'relative';
  wrapper.appendChild(popover);
}

function attachSwipeDelete(el, workoutId) {
  const THRESHOLD = 80;   // px past which a release asks to delete
  const MAX = 120;        // how far the card can slide
  const LOCK_PX = 8;      // movement needed before we decide horizontal vs vertical
  const deleteBg = el.parentElement?.querySelector('.swipe-delete-bg');

  let startX = 0, startY = 0, dx = 0;
  let axis = null;        // null (undecided) | 'x' (swiping) | 'y' (page is scrolling)
  let tracking = false, swiped = false;

  const reset = () => {
    el.style.transition = '';          // let the CSS transition animate the snap back
    el.style.transform = '';
    if (deleteBg) deleteBg.style.opacity = '0';
  };

  el.addEventListener('touchstart', e => {
    if (e.touches.length !== 1) { tracking = false; return; }
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    dx = 0; axis = null; swiped = false; tracking = true;
  }, { passive: true });

  el.addEventListener('touchmove', e => {
    if (!tracking) return;
    const mx = e.touches[0].clientX - startX;
    const my = e.touches[0].clientY - startY;

    // Decide once: mostly-horizontal = swipe, otherwise leave it to the page scroll
    if (!axis) {
      if (Math.abs(mx) < LOCK_PX && Math.abs(my) < LOCK_PX) return;
      axis = Math.abs(mx) > Math.abs(my) * 1.2 ? 'x' : 'y';
      if (axis === 'x') el.style.transition = 'none'; // follow the finger 1:1, no easing lag
    }
    if (axis !== 'x') return;

    dx = Math.min(0, mx);                 // only leftwards
    if (Math.abs(mx) > 10) swiped = true;
    el.style.transform = `translateX(${Math.max(dx, -MAX)}px)`;
    if (deleteBg) deleteBg.style.opacity = String(Math.min(1, Math.abs(dx) / 40));
  }, { passive: true });

  el.addEventListener('touchend', () => {
    if (!tracking) return;
    tracking = false;
    const wasSwipe = axis === 'x';
    const distance = dx;
    axis = null; dx = 0;
    setTimeout(() => { swiped = false; }, 400);

    if (wasSwipe && distance < -THRESHOLD) {
      el.style.transition = '';
      el.style.transform = `translateX(-${MAX}px)`;
      if (deleteBg) deleteBg.style.opacity = '1';
      showConfirm({
        icon: '🗑️',
        title: 'Delete Workout',
        body: 'This workout will be removed. You can undo for a few seconds after.',
        confirmLabel: 'Delete',
        danger: true,
        onConfirm: () => deleteWorkout(workoutId),
        onCancel: reset
      });
    } else {
      reset();
    }
  });

  // iOS cancels the touch when it takes over for scrolling or a system gesture.
  // Without this the card stayed stuck half-open.
  el.addEventListener('touchcancel', () => {
    tracking = false; axis = null; dx = 0; swiped = false;
    reset();
  });

  // A real swipe must not also count as a tap that opens the workout.
  el.addEventListener('click', e => {
    if (swiped) { e.stopImmediatePropagation(); e.preventDefault(); swiped = false; }
  }, true);
}

function deleteWorkout(id) {
  showConfirm({
    icon: '🗑️',
    title: 'Delete Workout',
    body: 'This workout will be removed. You can undo for a few seconds after.',
    confirmLabel: 'Delete',
    danger: true,
    onConfirm: () => {
      const idx = workouts.findIndex(w => w.id === id);
      if (idx === -1) return;
      const removed = workouts[idx];

      // Optimistic UI: remove locally right away so it feels instant
      workouts.splice(idx, 1);
      updateStats();
      renderHistory();

      let undone = false;
      const pendingDelete = setTimeout(async () => {
        if (undone) return;
        const { error: setsErr } = await supabaseClient.from('workout_sets').delete().eq('workout_id', id);
        const { error: wErr } = await supabaseClient.from('workouts').delete().eq('id', id);
        if (wErr || setsErr) {
          console.error(wErr || setsErr);
          // Cloud delete failed — restore locally so state doesn't drift from the cloud
          workouts.push(removed);
          workouts.sort((a, b) => new Date(b.date) - new Date(a.date));
          updateStats();
          renderHistory();
          toast('Failed to delete from cloud — restored.');
        }
      }, 5000);

      toastWithUndo('Workout deleted', '🗑️', () => {
        undone = true;
        clearTimeout(pendingDelete);
        workouts.push(removed);
        workouts.sort((a, b) => new Date(b.date) - new Date(a.date));
        updateStats();
        renderHistory();
        toast('Restored ✅');
      });
    }
  });
}

function openRestDayModal() {
  const overlay = document.getElementById('restTypeOverlay');
  overlay.classList.add('active');
  lockBodyScroll('restTypeOverlay');
  _gsapOpenOverlay(overlay);
}

function dismissRestTypeModal() {
  const overlay = document.getElementById('restTypeOverlay');
  unlockBodyScroll('restTypeOverlay');
  _gsapCloseOverlay(overlay, () => overlay.classList.remove('active'));
}

async function logRestDay(restType) {
  dismissRestTypeModal();

  const todayStr = getLocalDateString();
  let selectedDate = document.getElementById('wDate').value || todayStr;
  const dateLabel = (selectedDate === todayStr) ? 'today' : formatDate(selectedDate);

  if (restDays.some(r => r.date === selectedDate)) {
    return toast(`Rest day already logged for ${dateLabel}.`);
  }

  const { error } = await supabaseClient.from('rest_days').insert({
    user_id: currentUser.id,
    rest_date: selectedDate,
    rest_type: restType
  });

  if (error) {
    console.error(error);
    return toast("Error logging rest day.");
  }

  restDays.push({ date: selectedDate, restType });
  updateStats();
  renderHistory();
  renderHeatmap();
  const label = restType === 'active' ? 'Active rest' : 'Rest day';
  toast(`${label} logged for ${dateLabel} ${restType === 'active' ? '🏃' : '🛌'}`);
}

function removeRestDay(date) {
  showConfirm({
    icon: '🗑️',
    title: 'Remove Rest Day',
    body: `Remove the rest day logged on ${formatDate(date)}? You can undo for a few seconds after.`,
    confirmLabel: 'Remove',
    danger: true,
    onConfirm: () => {
      const idx = restDays.findIndex(r => r.date === date);
      if (idx === -1) return;
      const removed = restDays[idx];

      restDays.splice(idx, 1);
      updateStats();
      renderHistory();
      renderProgress();
      renderHeatmap();

      let undone = false;
      const pendingDelete = setTimeout(async () => {
        if (undone) return;
        const { error } = await supabaseClient
          .from('rest_days')
          .delete()
          .match({ user_id: currentUser.id, rest_date: date });
        if (error) {
          console.error(error);
          restDays.push(removed);
          restDays.sort((a, b) => new Date(b.date) - new Date(a.date));
          updateStats();
          renderHistory();
          renderProgress();
          renderHeatmap();
          toast('Failed to remove from cloud — restored.');
        }
      }, 5000);

      toastWithUndo('Rest day removed', '🗑️', () => {
        undone = true;
        clearTimeout(pendingDelete);
        restDays.push(removed);
        restDays.sort((a, b) => new Date(b.date) - new Date(a.date));
        updateStats();
        renderHistory();
        renderProgress();
        renderHeatmap();
        toast('Restored ✅');
      });
    }
  });
}

// Everything that reads recovery logs
function refreshRecoveryViews() {
  renderRecoveryHistory();
  renderNutritionInsights();
  renderReadinessCard();
  checkRecoveryReminder();
  renderProgress();
}

function removeRecoveryLog(date) {
  showConfirm({
    icon: '🗑️',
    title: 'Delete check-in',
    body: `Delete the recovery check-in from ${formatDate(date)}? You can undo for a few seconds after.`,
    confirmLabel: 'Delete',
    danger: true,
    onConfirm: () => {
      const idx = recoveryLogs.findIndex(r => r.date === date);
      if (idx === -1) return;
      const removed = recoveryLogs[idx];

      recoveryLogs.splice(idx, 1);
      refreshRecoveryViews();

      let undone = false;
      const pendingDelete = setTimeout(async () => {
        if (undone) return;
        const { error } = await supabaseClient
          .from('recovery_logs')
          .delete()
          .match({ user_id: currentUser.id, log_date: date });
        if (error) {
          console.error(error);
          recoveryLogs.push(removed);
          recoveryLogs.sort((a, b) => new Date(b.date) - new Date(a.date));
          refreshRecoveryViews();
          toast('Failed to delete from cloud — restored.');
        }
      }, 5000);

      toastWithUndo('Check-in deleted', '🗑️', () => {
        undone = true;
        clearTimeout(pendingDelete);
        recoveryLogs.push(removed);
        recoveryLogs.sort((a, b) => new Date(b.date) - new Date(a.date));
        refreshRecoveryViews();
        toast('Restored ✅');
      });
    }
  });
}

async function toggleRestDayType(date) {
  const entry = restDays.find(r => r.date === date);
  if (!entry) return;

  const previousType = entry.restType;
  const newType = previousType === 'active' ? 'complete' : 'active';

  // Optimistic update
  entry.restType = newType;
  renderHistory();
  renderProgress();
  renderHeatmap();

  const { error } = await supabaseClient
    .from('rest_days')
    .update({ rest_type: newType })
    .match({ user_id: currentUser.id, rest_date: date });

  if (error) {
    console.error(error);
    entry.restType = previousType; // revert on failure
    renderHistory();
    renderProgress();
    renderHeatmap();
    return toast('Failed to update rest day.');
  }

  toast(newType === 'active' ? 'Switched to Active Rest 🏃' : 'Switched to Complete Rest 🛋️');
}

function showRecap(workout, isVolumePR) {
  const vol = workout.exercises.reduce((a, e) => a + e.sets * e.reps * e.weight, 0);
  const totalSets = workout.exercises.reduce((a, e) => a + e.sets, 0);
  const uniqueMuscles = [...new Set(workout.exercises.map(e => e.muscle).filter(Boolean))];

  // Hero
  document.getElementById('recapWorkoutName').textContent = workout.name;
  const muscleStr = uniqueMuscles.length ? ` · ${uniqueMuscles.join(' + ')}` : '';
  document.getElementById('recapDate').textContent = formatDate(workout.date) + muscleStr;

  // Stat cards
  document.getElementById('recapStats').innerHTML = `
    <div class="recap-stat">
      <div class="recap-stat-val">${workout.duration || '—'}</div>
      <div class="recap-stat-label">Minutes</div>
    </div>
    <div class="recap-stat">
      <div class="recap-stat-val">${Math.round(vol).toLocaleString()}</div>
      <div class="recap-stat-label">Total Volume (kg)</div>
    </div>
    <div class="recap-stat">
      <div class="recap-stat-val">${totalSets}</div>
      <div class="recap-stat-label">Total Sets</div>
    </div>
  `;

  // Build PRs map to detect new PRs in this session
  const prevPRs = {};
  workouts.slice(1).forEach(w => {
    w.exercises.forEach(e => {
      const key = e.name.toLowerCase();
      if (!prevPRs[key] || e.weight > prevPRs[key]) prevPRs[key] = e.weight;
    });
  });

  // Group flat exercises by name — same grouping the History detail view uses,
  // so a session with 3 sets of Bench Press shows as ONE row with stacked sets,
  // not 3 separate rows.
  const grouped = {};
  workout.exercises.forEach(e => {
    const key = e.name.toLowerCase();
    if (!grouped[key]) grouped[key] = { name: e.name, muscle: e.muscle, setsData: [] };
    grouped[key].setsData.push({ s: e.sets, r: e.reps, w: e.weight });
  });

  let tableRows = '';
  Object.values(grouped).forEach(group => {
    const totalVol = group.setsData.reduce((a, e) => a + (e.s * e.r * e.w), 0);
    const max1RM = Math.max(...group.setsData.map(e => calculate1RM(e.w, e.r)));
    const maxWeight = Math.max(...group.setsData.map(e => e.w));
    const isPR = maxWeight > (prevPRs[group.name.toLowerCase()] || 0);

    // Stack the load entries visually using line breaks, same as History detail
    const setsHtml = group.setsData.map(e => e.s).join('<br>');
    const repsHtml = group.setsData.map(e => e.r).join('<br>');
    const weightHtml = group.setsData.map(e => e.w).join('<br>');

    tableRows += `<tr>
      <td class="nm">${escapeHtml(group.name)}${isPR ? '<span class="recap-pr-badge">NEW PR</span>' : ''}</td>
      <td>${setsHtml}</td>
      <td>${repsHtml}</td>
      <td>${weightHtml}</td>
      <td>${Math.round(totalVol)}</td>
      <td>${Math.round(max1RM)}</td>
    </tr>`;
  });
  document.getElementById('recapTableBody').innerHTML = tableRows;

  // Notes
  const notesEl = document.getElementById('recapNotes');
  const notesText = document.getElementById('recapNotesText');
  if (workout.notes) {
    notesText.textContent = workout.notes;
    notesEl.style.display = 'block';
  } else {
    notesEl.style.display = 'none';
  }

  if (isVolumePR) toast('New all-time volume PR!', '🔥');

  document.getElementById('recapOverlay').classList.add('active');
  lockBodyScroll('recapOverlay');
}

function closeRecap() {
  document.getElementById('recapOverlay').classList.remove('active');
  unlockBodyScroll('recapOverlay');
}

function closeRecapAndGoHistory() {
  closeRecap();
  switchTab('history', document.querySelector('.tab:nth-child(2)'));
}

// Saves/shares a generated poster canvas as an image. iOS Safari (including
// homescreen-installed PWAs) does not reliably support the <a download>
// trick — it either navigates to the data URI instead of downloading, or
// does nothing visible at all in standalone mode. The Web Share API with a
// File is the actual working approach there: it opens the native share
// sheet, from which "Save Image" (or sharing directly to Messages/
// Instagram/etc.) works correctly. Desktop browsers mostly don't support
// sharing files, so they fall back to the original direct-download method.
async function sharePosterImage(canvas, filename) {
  try {
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', 0.95));
    if (!blob) throw new Error('Canvas produced an empty image');
    const file = new File([blob], filename, { type: 'image/jpeg' });

    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'CtrlSet' });
      toast('Shared!', '📸');
      return;
    }
  } catch (err) {
    // Tapping "Cancel" on the native share sheet rejects with an
    // AbortError — that's a normal cancellation, not a failure.
    if (err && err.name === 'AbortError') return;
    console.error('Web Share failed, falling back to direct download:', err);
  }

  // Fallback for browsers without file-sharing support (mainly desktop).
  const link = document.createElement('a');
  link.download = filename;
  link.href = canvas.toDataURL('image/jpeg', 0.95);
  link.click();
  toast('Poster saved. Ready to share.', '📸');
}

function shareProgress() {
  toast('Generating poster…', '⏳');

  const node = document.getElementById('share-node');
  const { start, end } = getMonthBounds(0);
  const stats = computePeriodStats(start, end);
  const prs = getPRsInPeriod(start, end);
  const achievements = computeAchievements();
  const unlockedCount = achievements.filter(a => a.unlocked).length;
  const monthLabel = new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' });

  const dark = !document.body.classList.contains('light-mode');

  node.innerHTML = `
    <div class="share-content poster${dark ? ' dark' : ''}">
      <div class="poster-top">
        <div class="poster-logo">CTRL<span>SET</span></div>
        <div class="poster-date">${escapeHtml(monthLabel)}</div>
      </div>
      <div class="poster-title">Progress report</div>
      <div class="poster-stats">
        <div class="poster-stat hi"><div class="l">Volume</div><div class="v">${Math.round(stats.volume).toLocaleString()} kg</div></div>
        <div class="poster-stat"><div class="l">Workouts</div><div class="v">${stats.workoutCount}</div></div>
        <div class="poster-stat"><div class="l">Best streak</div><div class="v">${stats.bestStreak}d</div></div>
      </div>
      ${prs.length ? `
      <div class="poster-box">
        <div class="l">PRs this month</div>
        <div class="poster-pills">
          ${prs.map(pr => `<span class="poster-pill">${escapeHtml(pr.name)} ${pr.weight}kg</span>`).join('')}
        </div>
      </div>` : ''}
      <div class="poster-ach"><span class="l">Badges unlocked</span><span class="v">${unlockedCount}/${achievements.length}</span></div>
    </div>
  `;

  setTimeout(() => {
    html2canvas(node.querySelector('.share-content'), {
      backgroundColor: null,
      scale: 2,
      logging: false,
      useCORS: true
    }).then(async canvas => {
      await sharePosterImage(canvas, `ctrlset-progress-${getLocalDateString()}.jpg`);
      node.innerHTML = '';
    }).catch(err => {
      console.error(err);
      toast('Failed to generate image.');
    });
  }, 150);
}

function shareWorkout(id) {
  const w = workouts.find(x => x.id === id);
  if (!w) return;
  
  toast('Generating poster…', '⏳');
  
  const vol = w.exercises.reduce((a, e) => a + (e.sets * e.reps * e.weight), 0);
  const node = document.getElementById('share-node');
  
  // Group flat data into blocks for a cleaner poster
  const grouped = {};
  w.exercises.forEach(e => {
    const key = e.name.toLowerCase();
    if (!grouped[key]) grouped[key] = { name: e.name, muscle: e.muscle, loads: [] };
    grouped[key].loads.push({ s: e.sets, r: e.reps, w: e.weight });
  });

  const dark = !document.body.classList.contains('light-mode');

  node.innerHTML = `
    <div class="share-content poster${dark ? ' dark' : ''}">
      <div class="poster-top">
        <div class="poster-logo">CTRL<span>SET</span></div>
        <div class="poster-date">${formatDate(w.date)}</div>
      </div>
      <div class="poster-title">${escapeHtml(w.name)}</div>
      <div class="poster-stats">
        <div class="poster-stat hi"><div class="l">Total volume</div><div class="v">${Math.round(vol).toLocaleString()} kg</div></div>
        ${w.duration ? `<div class="poster-stat"><div class="l">Duration</div><div class="v">${w.duration} min</div></div>` : ''}
      </div>
      <div class="poster-box">
        <div class="l">Exercises</div>
        ${Object.values(grouped).map(group => `
          <div class="poster-ex">
            <div class="poster-ex-h"><b>${escapeHtml(group.name)}</b>${group.muscle ? `<span>${escapeHtml(group.muscle)}</span>` : ''}</div>
            <div class="poster-pills">
              ${group.loads.map(l => `<span class="poster-pill">${l.s} × ${l.r} @ ${l.w}kg</span>`).join('')}
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;

  setTimeout(() => {
    // Target the specific inner content so background styling stays perfectly bound
    html2canvas(node.querySelector('.share-content'), {
      backgroundColor: null,
      scale: 2,
      logging: false,
      useCORS: true
    }).then(async canvas => {
      await sharePosterImage(canvas, `ctrlset-${w.date.replace(/-/g, '')}.jpg`);
      node.innerHTML = ''; // Clean up invisible DOM
    }).catch(err => {
      console.error(err);
      toast('Failed to generate image.');
    });
  }, 150); // slight delay to ensure fonts render before snapping
}
