let timerInterval = null;
let timerSeconds = 0;
let timerTotal = 0;          // length of the current rest, for the progress ring
let restContextName = '';    // exercise whose set started this rest
let autoMinInterval = null;
const AUTO_MIN_SECONDS = 6;
const RING_C = 2 * Math.PI * 114;

function startTimer(seconds, contextName) {
  timerSeconds = seconds;
  timerTotal = seconds;
  if (contextName !== undefined) restContextName = contextName;
  updateTimerDisplay();

  const widget = document.getElementById('restTimerWidget');
  const miniPill = document.getElementById('miniTimerPill');

  widget.classList.add('active');
  widget.classList.remove('blinking');
  miniPill.style.display = 'none'; // Ensure mini pill is hidden when maximized
  miniPill.classList.remove('blinking');
  document.getElementById('rtSkip').textContent = 'Skip rest';
  document.getElementById('rtKicker').textContent = 'Rest';
  lockBodyScroll('timer');

  // The up-next card is computed a moment later so the set that just
  // started this rest has already been counted.
  setTimeout(renderUpNext, 60);
  startAutoMinimize();

  if (timerInterval) clearInterval(timerInterval);

  timerInterval = setInterval(() => {
    if (timerSeconds > 0) {
      timerSeconds--;
      updateTimerDisplay();
    }

    if (timerSeconds <= 0) {
      clearInterval(timerInterval);
      widget.classList.add('blinking');
      miniPill.classList.add('blinking');
      document.getElementById('rtSkip').textContent = 'Start next set';
      document.getElementById('rtKicker').textContent = 'Rest over';
      if (!widget.classList.contains('active')) toast('Rest time is up!', '⏰'); // visible already when full-screen
      if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 200]);
    }
  }, 1000);
}

function triggerSmartTimer(exerciseName, exerciseMuscle) {
  if (!exerciseName) return;
  const isLeg = (exerciseMuscle || '').toLowerCase() === 'legs';
  const isHeavy = isLeg || HEAVY_COMPOUNDS.some(c => exerciseName.toLowerCase().includes(c));
  const seconds = isHeavy ? 180 : 60;
  startTimer(seconds, exerciseName); // the timer screen itself shows it, no toast needed
}

function minimizeTimer() {
  clearAutoMinimize();
  document.getElementById('restTimerWidget').classList.remove('active');
  document.getElementById('miniTimerPill').style.display = 'block';
  unlockBodyScroll('timer'); // Minimized to a small pill — no longer blocking the page
}

function maximizeTimer() {
  clearAutoMinimize(); // opened on purpose, so it stays until you close it
  setAutoHint('');
  document.getElementById('miniTimerPill').style.display = 'none';
  document.getElementById('restTimerWidget').classList.add('active');
  renderUpNext();
  lockBodyScroll('timer');
}

function stopTimer() {
  if (timerInterval) clearInterval(timerInterval);
  clearAutoMinimize();
  const wasFullscreen = document.getElementById('restTimerWidget').classList.contains('active');
  document.getElementById('restTimerWidget').classList.remove('active', 'blinking');
  document.getElementById('miniTimerPill').style.display = 'none';
  document.getElementById('miniTimerPill').classList.remove('blinking');
  unlockBodyScroll('timer');
}

function adjustTimer(sec) {
  timerSeconds += sec;
  if (timerSeconds < 0) timerSeconds = 0;
  timerTotal = Math.max(1, timerTotal + sec, timerSeconds);
  updateTimerDisplay();

  const widget = document.getElementById('restTimerWidget');
  const miniPill = document.getElementById('miniTimerPill');
  if (timerSeconds > 0 && widget.classList.contains('blinking')) {
    widget.classList.remove('blinking');
    miniPill.classList.remove('blinking');
    const keepTotal = timerTotal;
    startTimer(timerSeconds);
    timerTotal = keepTotal;
    clearAutoMinimize(); // you are adjusting it, so keep it open
    setAutoHint('');
    updateTimerDisplay();
  }
}

function formatRest(sec) {
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`;
}

function updateTimerDisplay() {
  const formatted = formatRest(timerSeconds);
  document.getElementById('timerDisplay').textContent = formatted;
  document.getElementById('miniTimerClock').textContent = formatted;
  const prog = document.getElementById('rtProg');
  if (prog) {
    const frac = timerTotal > 0 ? Math.min(1, timerSeconds / timerTotal) : 0;
    prog.style.strokeDashoffset = (RING_C * (1 - frac)).toFixed(1);
  }
  const sub = document.getElementById('rtSub');
  if (sub) sub.textContent = restContextName ? `After ${restContextName}` : '';
}

// ── Auto-minimize: the full screen steps aside after a few seconds so you
// can get back to your sets. Touching the screen keeps it open.
function setAutoHint(text) {
  const el = document.getElementById('rtAuto');
  if (el) el.textContent = text;
}

function startAutoMinimize() {
  clearAutoMinimize();
  let left = AUTO_MIN_SECONDS;
  setAutoHint(`Minimizes in ${left}s · tap to keep open`);
  autoMinInterval = setInterval(() => {
    left--;
    if (left <= 0) { minimizeTimer(); setAutoHint(''); return; }
    setAutoHint(`Minimizes in ${left}s · tap to keep open`);
  }, 1000);
}

function clearAutoMinimize() {
  if (autoMinInterval) { clearInterval(autoMinInterval); autoMinInterval = null; }
}

// Any touch on the timer screen (that isn't a button doing its own thing)
// means "I'm looking at this", so stop the countdown.
function pinTimer(e) {
  if (!autoMinInterval) return;
  clearAutoMinimize();
  setAutoHint('Staying open');
}

// ── "Up next" card ──
let upNextBid = null;

function getUpNext() {
  const all = [...document.querySelectorAll('#exercisesList > .exercise-block')];
  // Start from the exercise that just had a set (more sets of it come first),
  // then move down the list and wrap around to anything unfinished above.
  const cur = restContextName.toLowerCase();
  const startIdx = Math.max(0, all.findIndex(b => b.querySelector('[data-field="name"]').value.trim().toLowerCase() === cur));
  const blocks = cur ? [...all.slice(startIdx), ...all.slice(0, startIdx)] : all;
  for (const b of blocks) {
    const name = b.querySelector('[data-field="name"]').value.trim();
    if (!name) continue;
    for (const r of b.querySelectorAll('.load-row')) {
      const need = Math.max(1, parseFloat(r.querySelector('[data-field="sets"]').value) || 1);
      const got = parseInt(r.querySelector('.set-counter')?.dataset.sets || '0');
      if (got < need) {
        const last = (b.querySelector('.last')?.textContent || '').replace(/^Last time:\s*/, '').replace(/\s*·\s*best est\. 1RM.*$/, '');
        return { bid: b.id.replace('exb-', ''), name, set: got + 1, of: need, last };
      }
    }
  }
  return null;
}

function renderUpNext() {
  const card = document.getElementById('rtNext');
  if (!card) return;
  const next = getUpNext();
  upNextBid = next ? next.bid : null;
  card.disabled = !next;
  if (!next) {
    document.getElementById('rtNextName').textContent = 'All sets done';
    document.getElementById('rtNextMeta').textContent = 'Finish your session when you are ready.';
    return;
  }
  document.getElementById('rtNextName').textContent = next.name;
  document.getElementById('rtNextMeta').textContent =
    `Set ${next.set} of ${next.of}${next.last ? ` · Last: ${next.last}` : ''}`;
}

// Tap the card: close the timer screen and bring that exercise into view
function jumpToUpNext() {
  const bid = upNextBid;
  minimizeTimer();
  setAutoHint('');
  const block = bid && document.getElementById('exb-' + bid);
  if (block) {
    if (block.classList.contains('collapsed')) expandBlock(bid);
    block.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }
}

let sessionStartTime = null;
let sessionClockInterval = null;

function startSession() {
  const name = document.getElementById('wName').value.trim();
  if (!name) {
    toggleCustomName(true);
    return toast('Pick a routine or name your workout first!');
  }

  sessionStartTime = new Date();
  // Always stamp date to the actual start date (handles cross-midnight sessions)
  document.getElementById('wDate').value = getLocalDateString(sessionStartTime);

  document.getElementById('sessionStartLabel').textContent =
    sessionStartTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  setSessionUI(true);

  sessionClockInterval = setInterval(() => {
    const elapsed = Math.floor((Date.now() - sessionStartTime) / 1000);
    const m = Math.floor(elapsed / 60).toString().padStart(2, '0');
    const s = (elapsed % 60).toString().padStart(2, '0');
    document.getElementById('sessionClock').textContent = `${m}:${s}`;
    // Keep date field current if session crosses midnight
    const nowDate = getLocalDateString();
    const dateField = document.getElementById('wDate');
    if (dateField.value !== nowDate) dateField.value = nowDate;
    // Update live session volume
    updateSessionVolume();
    saveDraft();
  }, 1000);

  // Show last time this workout was done
  updateLastSessionInfo(document.getElementById('wName').value.trim());
}

// One place that flips every piece of "session running" UI: the big Start /
// live button, the meta strip, and the floating End Session button.
function setSessionUI(running) {
  const btn = document.getElementById('sessionToggleBtn');
  btn.classList.toggle('live', running);
  btn.classList.toggle('running', running);
  document.getElementById('goA').textContent = running ? '■' : '▶';
  document.getElementById('sessionBar').classList.toggle('active', running);
  document.getElementById('fabEndSession').style.display = running ? 'flex' : 'none';
  if (!running) document.getElementById('sessionClock').textContent = '00:00';
  if (typeof updateGoButton === 'function') updateGoButton();
  if (typeof scheduleCoach === 'function') scheduleCoach();
}

function toggleSession() {
  if (!sessionStartTime) {
    startSession();
  } else {
    confirmEndSession();
  }
}

function cancelSession() {
  showConfirm({
    icon: '✕',
    title: 'Cancel Session',
    body: 'Nothing will be saved. Are you sure you want to discard this session?',
    confirmLabel: 'Yes, Cancel',
    danger: true,
    onConfirm: () => {
      clearInterval(sessionClockInterval);
      sessionClockInterval = null;
      sessionStartTime = null;
      setSessionUI(false);
      toast('Session cancelled');
      localStorage.removeItem('ctrlset_draft');
    }
  });
}

function confirmEndSession() {
  const exercises = collectExercises();
  if (!exercises.length) return toast('Add at least one exercise first!');
  const elapsed = Math.floor((Date.now() - sessionStartTime) / 1000);
  const mins = Math.round(elapsed / 60);
  showConfirm({
    icon: '💾',
    title: 'End Session',
    body: `Save workout after ${mins} min?`,
    confirmLabel: 'Save & End',
    onConfirm: () => saveWorkout(mins)
  });
}

function saveDraft() {
  if (!sessionStartTime) return; // Only save if a session is actively running
  const draft = {
    name: document.getElementById('wName').value.trim(),
    date: document.getElementById('wDate').value,
    notes: document.getElementById('wNotes').value.trim(),
    startTime: sessionStartTime.getTime(), // Save the exact time it started
    exercises: collectExercises()
  };
  localStorage.setItem('ctrlset_draft', JSON.stringify(draft));

  // Briefly flash a "Saved" indicator so the user knows their progress
  // is safe even if the app closes or crashes mid-session.
  const indicator = document.getElementById('autosaveIndicator');
  if (indicator) {
    indicator.style.opacity = '1';
    clearTimeout(indicator._fadeTimeout);
    indicator._fadeTimeout = setTimeout(() => { indicator.style.opacity = '0'; }, 1200);
  }
}

function checkAndRestoreDraft() {
  const draftStr = localStorage.getItem('ctrlset_draft');
  if (!draftStr) return;

  showConfirm({
    icon: '📝',
    title: 'Resume Workout?',
    body: 'You have an unfinished workout in progress. Would you like to resume it?',
    confirmLabel: 'Resume',
    onConfirm: () => {
      try {
        const draft = JSON.parse(draftStr);
        document.getElementById('wName').value = draft.name || '';
        document.getElementById('wDate').value = draft.date || '';
        document.getElementById('wNotes').value = draft.notes || '';
        
        document.getElementById('exercisesList').innerHTML = '';
        blockCount = 0; loadCount = 0;

        // Regroup the flat drafted exercises into UI blocks
        if (draft.exercises && draft.exercises.length > 0) {
          const grouped = {};
          draft.exercises.forEach(e => {
            const key = e.name.toLowerCase();
            if (!grouped[key]) grouped[key] = { name: e.name, muscle: e.muscle, loads: [] };
            grouped[key].loads.push(e);
          });
          
          Object.values(grouped).forEach(group => {
            // 1. Generate the block (this automatically increments blockCount to the correct number)
            addExerciseBlock({ name: group.name, muscle: group.muscle });
            
            // 2. Grab the actual ID that was just created
            const bid = blockCount;
            
            // 3. Clear the default empty load row it generated
            const loadContainer = document.getElementById('loads-' + bid);
            if (loadContainer) loadContainer.innerHTML = '';
            
            // 4. Insert your saved sets and reps from the draft
            group.loads.forEach(load => addLoadRow(bid, load));
          });
        } else {
          addExerciseBlock();
        }

        // Restart the session clock
        sessionStartTime = new Date(draft.startTime);
        document.getElementById('sessionStartLabel').textContent = sessionStartTime.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
        setSessionUI(true);
        renderRoutineChips();

        // Re-run once now (covers the case workouts already loaded) and again
        // once cloud sync finishes, so it works regardless of load order.
        updateLastSessionInfo(draft.name || '');
        document.addEventListener('ctrlset:workoutsLoaded', () => {
          updateLastSessionInfo(document.getElementById('wName').value.trim());
          document.querySelectorAll('.exercise-block').forEach(block => {
            const bid = block.id.replace('exb-', '');
            block.querySelectorAll('.load-row').forEach(row => {
              const lid = row.id.split('-')[2];
              updateDeltaLoad(bid, lid);
            });
          });
        }, { once: true });

        sessionClockInterval = setInterval(() => {
          const elapsed = Math.floor((Date.now() - sessionStartTime) / 1000);
          const m = Math.floor(elapsed / 60).toString().padStart(2, '0');
          const s = (elapsed % 60).toString().padStart(2, '0');
          document.getElementById('sessionClock').textContent = `${m}:${s}`;
          updateSessionVolume();
          saveDraft(); // Keep saving
        }, 1000);
        
        toast('Draft restored!');
      } catch (e) {
        localStorage.removeItem('ctrlset_draft');
      }
    },
    onCancel: () => {
      localStorage.removeItem('ctrlset_draft');
      toast('Draft discarded.');
    }
  });
}