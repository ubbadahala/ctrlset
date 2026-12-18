function updateStats() {
  // 1. Total workouts
  animateValue('statTotal', workouts.length);

  // 2. Workouts this week (Monday-based, same as the History week headers)
  const weekStartStr = getWeekStartStr();
  animateValue('statWeek', workouts.filter(w => w.date >= weekStartStr).length);

  // 3. All-time volume (compact: 1.00M)
  const totalVol = workouts.reduce((acc, w) => acc + workoutVolume(w), 0);
  animateValue('statVolume', Math.round(totalVol), 800, formatCompact);

  // 4. Streak (workouts + rest days)
  const activeDates = new Set([...workouts.map(w => w.date), ...restDays.map(r => r.date)]);
  let streak = 0;
  const today = new Date();
  for (let i = 0; i < 365; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    if (activeDates.has(getLocalDateString(d))) streak++;
    else if (i > 0) break;
  }
  animateValue('statStreak', streak);

  // 5. Badges unlocked
  const badgesEl = document.getElementById('statBadges');
  if (badgesEl && typeof computeAchievements === 'function') {
    const all = computeAchievements();
    badgesEl.textContent = `${all.filter(a => a.unlocked).length}/${all.length}`;
  }

  // 6. Hero bar + "days since last session" strip
  if (typeof updateWeeklyTargetBar === 'function') updateWeeklyTargetBar();
  if (typeof renderSessionAlert === 'function') renderSessionAlert();
}

function refreshWorkoutNameDB() {
  const dl = document.getElementById('workout-name-db');
  if (!dl) return;
  const names = [...new Set(workouts.map(w => w.name))];
  dl.innerHTML = names.map(n => `<option value="${n}">`).join('');
}

// Register the service worker after the page has fully loaded, so it
// doesn't compete with initial page-load bandwidth. Enables installing
// CtrlSet to a home screen and loading the app shell offline.
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(err => {
      console.error('Service worker registration failed:', err);
    });
  });
}

document.addEventListener('DOMContentLoaded', () => {
  const now = new Date();

  document.getElementById('rDate').value = getLocalDateString();
  document.getElementById('wDate').value = getLocalDateString();
  
  // This uses local time automatically, so it's perfectly safe:
  document.getElementById('dateDisplay').textContent =
    `${now.toLocaleDateString('en-US', { weekday: 'short' })} · ${now.getDate()} ${now.toLocaleDateString('en-US', { month: 'short' })}`;

  // Theme class is applied before first paint (see index.html); sync the toggle + chart defaults
  const isLight = document.body.classList.contains('light-mode');
  const lightToggle = document.getElementById('lightModeToggle');
  if (lightToggle) lightToggle.checked = isLight;
  if (typeof applyChartDefaults === 'function') applyChartDefaults(isLight);

  // Restore weekly target
  const storedTarget = parseInt(localStorage.getItem('ctrlset_weekly_target') || '0');
  if (!currentUser) weeklyTarget = storedTarget; // never clobber a target the cloud sync already loaded
  const targetInput = document.getElementById('weeklyTargetInput');
  if (targetInput && !targetInput.value && weeklyTarget) targetInput.value = weeklyTarget;

  renderExerciseDB();
  refreshWorkoutNameDB();
  renderSettingsExerciseList();
  if (!document.querySelector('#exercisesList .exercise-block')) addExerciseBlock();
  renderRoutineChips();
  updateStats();
  checkAndRestoreDraft();
  initDetailedChartsState();

  document.getElementById('confirmOverlay').addEventListener('click', e => {
    if (e.target.id === 'confirmOverlay') dismissConfirm();
  });

  document.getElementById('restTypeOverlay').addEventListener('click', e => {
    if (e.target.id === 'restTypeOverlay') dismissRestTypeModal();
  });

  document.getElementById('repeatWorkoutOverlay').addEventListener('click', e => {
    if (e.target.id === 'repeatWorkoutOverlay') dismissRepeatWorkoutModal();
  });

  document.getElementById('injuryNoteOverlay').addEventListener('click', e => {
    if (e.target.id === 'injuryNoteOverlay') dismissInjuryNoteModal();
  });

  // Handle PWA install shortcuts (manifest.json "shortcuts" -> ?action=...),
  // letting a long-press on the home screen icon jump straight to a task.
  const shortcutAction = new URLSearchParams(location.search).get('action');
  if (shortcutAction === 'start-workout') {
    setTimeout(() => document.getElementById('wName')?.focus(), 300);
  } else if (shortcutAction === 'log-recovery') {
    setTimeout(() => { if (typeof scrollToRecoveryForm === 'function') scrollToRecoveryForm(); }, 300);
  }
  if (shortcutAction) window.history.replaceState({}, '', location.pathname);
});
