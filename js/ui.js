let _confirmCallback = null;
let _cancelCallback = null;

// ── BODY SCROLL LOCK ──
// Counter-based so nested/rapid open-close doesn't unlock prematurely,
// even though in practice this app always closes one overlay before
// opening the next. Uses position:fixed rather than just overflow:hidden
// since that's the reliable way to stop background scroll/touch
// rubber-banding on iOS Safari specifically; scroll position is saved and
// restored so the page doesn't visually jump on lock/unlock.
// ── Page scroll lock ──────────────────────────────────────────────────
// Every overlay (sheet, confirm dialog, recap, rest timer, login) holds its own
// named lock. The page is frozen while at least one lock is held. Names make
// lock/unlock idempotent, so a double tap, a timer restarting while it is open,
// or an overlay closing twice can no longer leave the page stuck.
const _scrollLocks = new Set();
let _savedScrollY = 0;

function lockBodyScroll(key = 'anon') {
  if (_scrollLocks.size === 0) {
    _savedScrollY = window.scrollY;
    document.body.style.top = `-${_savedScrollY}px`;
    document.body.classList.add('scroll-locked');
  }
  _scrollLocks.add(key);
}

function unlockBodyScroll(key = 'anon') {
  _scrollLocks.delete(key);
  if (_scrollLocks.size === 0 && document.body.classList.contains('scroll-locked')) {
    document.body.classList.remove('scroll-locked');
    document.body.style.top = '';
    window.scrollTo(0, _savedScrollY);
  }
}

// Safety net: if the page is frozen but nothing is actually covering it, let go.
function healScrollLock() {
  if (!document.body.classList.contains('scroll-locked')) return;
  const overlayOpen = document.querySelector(
    '.modal-overlay.active, .confirm-overlay.active, .recap-overlay.active, .rest-timer-widget.active'
  );
  if (overlayOpen) return;
  _scrollLocks.clear();
  document.body.classList.remove('scroll-locked');
  document.body.style.top = '';
  window.scrollTo(0, _savedScrollY);
}
setInterval(healScrollLock, 1500);
document.addEventListener('visibilitychange', () => { if (!document.hidden) healScrollLock(); });
window.addEventListener('pageshow', healScrollLock);

// Shared entrance/exit for .modal-overlay and .confirm-overlay (and their
// inner .modal/.confirm-box content boxes). These previously animated via
// CSS transition on class toggle — not buggy on iOS the way the tab-view
// animations were (these elements never use display:none, so there's no
// display-switch timing issue), but consolidated here for consistency and
// because it removes needing near-identical transition CSS on 4 different
// selectors.
function _gsapOpenOverlay(overlay) {
  if (typeof gsap === 'undefined') return;
  const inner = overlay.querySelector('.modal, .confirm-box');
  gsap.fromTo(overlay, { opacity: 0 }, { opacity: 1, duration: 0.25, ease: 'power1.out' });
  if (inner) gsap.fromTo(inner, { y: 12, scale: 0.96 }, { y: 0, scale: 1, duration: 0.3, ease: 'power2.out' });
}

function _gsapCloseOverlay(overlay, onComplete) {
  if (typeof gsap === 'undefined') { if (onComplete) onComplete(); return; }
  gsap.to(overlay, {
    opacity: 0, duration: 0.2, ease: 'power1.in',
    onComplete: () => {
      gsap.set(overlay, { clearProps: 'opacity' });
      const inner = overlay.querySelector('.modal, .confirm-box');
      if (inner) gsap.set(inner, { clearProps: 'transform' });
      if (onComplete) onComplete();
    }
  });
}

// HELPER: Rolls numbers up smoothly. `format` turns the number into display text
// (defaults to a thousands-separated integer); the raw value is kept in data-v.
function animateValue(elementId, endValue, duration = 800, format = null) {
  const obj = document.getElementById(elementId);
  if (!obj) return;
  const fmt = format || (v => v.toLocaleString());

  const startValue = obj.dataset.v !== undefined
    ? Number(obj.dataset.v)
    : (parseInt(obj.innerText.replace(/,/g, '')) || 0);

  if (obj.dataset.v !== undefined && startValue === endValue) return; // nothing changed
  obj.dataset.v = endValue;

  if (typeof gsap === 'undefined' || startValue === endValue) {
    obj.textContent = fmt(endValue);
    return;
  }

  const counter = { value: startValue };
  gsap.to(counter, {
    value: endValue,
    duration: duration / 1000,
    ease: 'power4.out',
    onUpdate: () => { obj.textContent = fmt(Math.floor(counter.value)); },
    onComplete: () => { obj.textContent = fmt(endValue); } // exact final number
  });
}

function showConfirm({ icon = '', title, body, confirmLabel = 'Confirm', danger = false, onConfirm, onCancel = null }) {
  document.getElementById('confirmIcon').textContent = icon;
  document.getElementById('confirmIcon').style.display = icon ? 'block' : 'none';
  document.getElementById('confirmTitle').textContent = title;
  document.getElementById('confirmBody').textContent = body || '';
  
  const okBtn = document.getElementById('confirmOk');
  okBtn.textContent = confirmLabel;
  okBtn.className = 'confirm-btn confirm-btn-ok' + (danger ? ' danger' : '');
  
  _confirmCallback = onConfirm;
  _cancelCallback = onCancel;
  
  okBtn.onclick = () => { 
    // Save the callback before wiping it
    const cb = _confirmCallback; 
    
    // Wipe callbacks first so dismissConfirm doesn't accidentally cancel
    _confirmCallback = null;
    _cancelCallback = null;
    
    dismissConfirm(); 
    if (cb) cb(); 
  };
  
  document.getElementById('confirmOverlay').classList.add('active');
  lockBodyScroll('confirmOverlay');
  _gsapOpenOverlay(document.getElementById('confirmOverlay'));
}

function dismissConfirm() {
  const overlay = document.getElementById('confirmOverlay');
  unlockBodyScroll('confirmOverlay');
  _gsapCloseOverlay(overlay, () => overlay.classList.remove('active'));
  const cb = _cancelCallback;
  _confirmCallback = null;
  _cancelCallback = null;
  if (cb) cb();
}

function toastWithUndo(msg, icon, onUndo, duration = 5000) {
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    document.body.appendChild(container);
  }

  container.classList.toggle('lifted', isDockVisible());

  const el = document.createElement('div');
  el.className = 'toast-pill toast-pill-undo';
  el.innerHTML = `${icon ? `<span class="toast-ico">${icon}</span>` : ''} <span>${escapeHtml(msg)}</span> <button class="toast-undo-btn" type="button">Undo</button>`;
  container.appendChild(el);
  _animateToastIn(el);

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    _dismissToast(el, container);
  };

  el.querySelector('.toast-undo-btn').addEventListener('click', () => {
    onUndo();
    dismiss();
  });

  setTimeout(dismiss, duration);
}

// Shared entrance/exit animation for both toast() and toastWithUndo() —
// avoids duplicating the same GSAP calls twice, and replaces the previous
// CSS-animation + animationend-listener approach with GSAP's more precise
// onComplete-based sequencing.
function _animateToastIn(el) {
  if (typeof gsap === 'undefined') return;
  gsap.from(el, { opacity: 0, y: 20, scale: 0.9, duration: 0.4, ease: 'back.out(1.4)' });
}

function _dismissToast(el, container, onDone) {
  const cleanup = () => {
    el.remove();
    if (container.children.length === 0) container.classList.remove('lifted');
    if (onDone) onDone();
  };
  if (typeof gsap === 'undefined') { cleanup(); return; }
  gsap.to(el, { opacity: 0, y: 10, scale: 0.95, duration: 0.25, ease: 'power1.in', onComplete: cleanup });
}

function toast(msg, icon = '') {
  // 1. Get or create the container
  let container = document.getElementById('toastContainer');
  if (!container) {
    container = document.createElement('div');
    container.id = 'toastContainer';
    document.body.appendChild(container);
  }

  // 2. Your FAB Avoidance Logic applied to the Container
  container.classList.toggle('lifted', isDockVisible());

  // 3. Create the Premium Pill
  const el = document.createElement('div');
  el.className = 'toast-pill';
  el.innerHTML = `${icon ? `<span class="toast-ico">${icon}</span>` : ''} <span>${escapeHtml(msg)}</span>`;
  
  // 4. Add to screen
  container.appendChild(el);
  _animateToastIn(el);

  // 5. Clean up after 2.8 seconds
  setTimeout(() => _dismissToast(el, container), 2800);
}

const TAB_ORDER = ['log', 'history', 'progress', 'settings'];
let currentTab = 'log';
let _tabTransitionTween = null;

function switchTab(tab, btn) {
  if (tab === currentTab) return;

  const oldView = document.getElementById('view-' + currentTab);
  const newView = document.getElementById('view-' + tab);
  if (!oldView || !newView) return;

  // Fall back to an instant switch if GSAP failed to load (e.g. CDN
  // blocked/offline on first load before the service worker has cached
  // it) rather than leaving the app stuck mid-transition.
  if (typeof gsap === 'undefined') {
    oldView.classList.remove('active');
    newView.classList.add('active');
    currentTab = tab;
    document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
    if (btn) btn.classList.add('active');
    if (tab === 'history') { renderHistory(); renderRecoveryHistory(); }
    if (tab === 'progress') { renderProgress(); renderNutritionInsights(); renderHeatmap(); renderRadarChart(); }
    return;
  }

  // Guard against a rapid second tap mid-transition: kill any in-flight
  // tween and snap every view back to a clean, non-animating state.
  if (_tabTransitionTween) _tabTransitionTween.kill();
  document.querySelectorAll('.view').forEach(v => gsap.set(v, { clearProps: 'transform,opacity' }));

  const forward = TAB_ORDER.indexOf(tab) > TAB_ORDER.indexOf(currentTab);
  const exitX = forward ? -24 : 24;
  const enterFromX = forward ? 24 : -24;
  const DURATION = 0.18;

  document.querySelectorAll('.tab').forEach(t => t.classList.remove('active'));
  if (btn) btn.classList.add('active');

  // GSAP animates by setting inline styles directly through its own
  // rAF-driven ticker, rather than toggling CSS classes and hoping the
  // display:none->block switch and the animation start land in the right
  // order — which is exactly the WebKit quirk that made the old
  // hand-rolled version unreliable on iOS Safari.
  _tabTransitionTween = gsap.timeline({
    onComplete: () => {
      gsap.set(newView, { clearProps: 'transform,opacity' });
      _tabTransitionTween = null;
    }
  })
    // Step 1: slide the outgoing view away in the direction of travel.
    .to(oldView, { x: exitX, opacity: 0, duration: DURATION, ease: 'power1.in' })
    // Step 2: swap which view is visible, run the page's own render calls,
    // and set the incoming view's starting position — all synchronously,
    // between the two tweens.
    .call(() => {
      oldView.classList.remove('active');
      gsap.set(oldView, { clearProps: 'transform,opacity' });

      newView.classList.add('active');
      window.scrollTo(0, 0); // start the new tab at the top, not wherever the previous tab had scrolled to
      currentTab = tab;

      if (tab === 'history') { renderHistory(); renderRecoveryHistory(); }
      if (tab === 'progress') {
        renderProgress();
        renderNutritionInsights();
        renderHeatmap();
        renderRadarChart();
      }

      gsap.set(newView, { x: enterFromX, opacity: 0 });
    })
    // Step 3: bring the incoming view in from the opposite side.
    .to(newView, { x: 0, opacity: 1, duration: DURATION, ease: 'power1.out' });
}

function switchHistorySubTab(subTab) {
  document.getElementById('historyPanel-workouts').style.display = subTab === 'workouts' ? '' : 'none';
  document.getElementById('historyPanel-recovery').style.display = subTab === 'recovery' ? '' : 'none';
  ['workouts', 'recovery'].forEach(t => {
    const b = document.getElementById('historyTabBtn-' + t);
    b.classList.toggle('on', subTab === t);
    b.classList.toggle('active', subTab === t);
  });
}

// ── History filter UI ──
function setHistoryMuscle(btn) {
  document.querySelectorAll('#historyMuscleChips .chip').forEach(c => c.classList.toggle('on', c === btn));
  document.getElementById('historyMuscleFilter').value = btn.dataset.muscle || '';
  renderHistory();
}

function toggleHistoryFilters() {
  const panel = document.getElementById('historyFilters');
  const open = panel.classList.toggle('open');
  document.getElementById('historyFiltersBtn').classList.toggle('on', open);
}

// ── Log tab: extra check-in fields ──
function toggleCheckinMore() {
  const body = document.getElementById('checkinMore');
  const open = body.style.display === 'none';
  body.style.display = open ? 'block' : 'none';
  document.querySelector('#checkinMoreToggle span').textContent = open ? '− Hide extras' : '+ Soreness, supplements, date';
}

// ── Progress tab: all badges ──
function toggleAllBadges() {
  const grid = document.getElementById('achievementsGrid');
  const open = grid.style.display === 'none';
  grid.style.display = open ? '' : 'none';
  document.querySelector('#achievementsToggle span').textContent = open ? 'Hide all badges' : 'All badges';
}

let editingWorkoutId = null;
let editExerciseCount = 0;

function openModal(id) {
  // 1. Show the specific modal
  const overlay = document.getElementById(id);
  overlay.classList.add('active');
  lockBodyScroll(id);
  _gsapOpenOverlay(overlay);
  
  // 2. Shrink the main app background into the distance
  const mainApp = document.getElementById('mainAppContent');
  if (mainApp) {
    mainApp.classList.add('app-background-scaled');
  }
}

function closeModal(id) {
  // 1. Hide the specific modal
  const overlay = document.getElementById(id);
  unlockBodyScroll(id);
  _gsapCloseOverlay(overlay, () => overlay.classList.remove('active'));
  
  // 2. Bring the main app background back to the front
  const mainApp = document.getElementById('mainAppContent');
  if (mainApp) {
    mainApp.classList.remove('app-background-scaled');
  }
}

function openTutorial() {
  openModal('tutorialModal');
  localStorage.setItem('ctrlset_tutorial_seen', '1');
}

function toggleTutorialSection(headerEl) {
  const section = headerEl.closest('.tutorial-section');
  if (!section) return;
  const wasOpen = section.classList.contains('open');
  // Only one section open at a time keeps the modal from growing too tall
  section.parentElement.querySelectorAll('.tutorial-section.open').forEach(s => s.classList.remove('open'));
  if (!wasOpen) section.classList.add('open');
}

// Auto-show the tutorial once for brand-new users (no workouts logged yet
// and never dismissed it before), so first-time users get oriented without
// having to go hunt for a help menu.
function maybeShowTutorialForNewUser() {
  if (localStorage.getItem('ctrlset_tutorial_seen')) return;
  if (workouts.length > 0) return; // not a brand-new user, don't interrupt
  setTimeout(() => openTutorial(), 600);
}

function openViewWorkout(id) {
  const w = workouts.find(x => x.id === id);
  if (!w) return;

  const vol = w.exercises.reduce((a, e) => a + (e.sets * e.reps * e.weight), 0);

  document.getElementById('viewWName').textContent = w.name;
  document.getElementById('viewWDate').textContent = formatDate(w.date);
  document.getElementById('viewWDuration').textContent = w.duration || '0';
  document.getElementById('viewWVolume').textContent = Math.round(vol).toLocaleString();

  // Group the flat exercises back together by Name + Muscle for the UI
  const grouped = {};
  w.exercises.forEach(e => {
    const key = e.name.toLowerCase();
    if (!grouped[key]) grouped[key] = { name: e.name, muscle: e.muscle, setsData: [] };
    grouped[key].setsData.push({ s: e.sets, r: e.reps, w: e.weight });
  });

  const tbody = document.getElementById('viewWExercises');
  tbody.innerHTML = Object.values(grouped).map(group => {
    const totalVol = group.setsData.reduce((a, e) => a + (e.s * e.r * e.w), 0);
    const max1RM = Math.max(...group.setsData.map(e => calculate1RM(e.w, e.r)));

    // Stack the load entries visually using line breaks
    const setsHtml = group.setsData.map(e => e.s).join('<br>');
    const repsHtml = group.setsData.map(e => e.r).join('<br>');
    const weightHtml = group.setsData.map(e => e.w).join('<br>');

    return `
    <tr>
      <td class="nm">${escapeHtml(group.name)}${group.muscle ? `<span class="mu">${escapeHtml(group.muscle)}</span>` : ''}</td>
      <td>${setsHtml}</td>
      <td>${repsHtml}</td>
      <td>${weightHtml}</td>
      <td>${Math.round(totalVol)}</td>
      <td class="rm1">${Math.round(max1RM)}</td>
    </tr>`;
  }).join('');

  const notesContainer = document.getElementById('viewWNotesContainer');
  if (w.notes) {
    document.getElementById('viewWNotes').textContent = w.notes;
    notesContainer.style.display = 'block';
  } else {
    notesContainer.style.display = 'none';
  }

  document.getElementById('viewBtnEdit').onclick = () => { closeModal('viewWorkoutModal'); openEditWorkout(w.id); };
  document.getElementById('viewBtnShare').onclick = () => shareWorkout(w.id);
  document.getElementById('viewBtnDelete').onclick = () => { closeModal('viewWorkoutModal'); deleteWorkout(w.id); };

  openModal('viewWorkoutModal');
}

// Close modal when clicking overlay background
document.addEventListener('click', e => {
  if (e.target.classList.contains('modal-overlay')) {
    
    // STRICT GATEKEEPER: Prevent closing the login screen if no user is logged in
    if (e.target.id === 'authOverlay' && typeof currentUser !== 'undefined' && !currentUser) {
      // Optional: Add a little "shake" animation or toast here to tell them to log in
      return; 
    }
    
    closeModal(e.target.id);
  }
});

// Chart.js global defaults follow the theme (individual charts also pull
// their colours from chartThemeColors() in charts.js).
function applyChartDefaults(isLight) {
  if (typeof Chart === 'undefined') return;
  Chart.defaults.color = isLight ? '#8A8A84' : '#8A8A82';
  Chart.defaults.borderColor = isLight ? '#E6E6E0' : '#2A2A27';
  Chart.defaults.font.family = getComputedStyle(document.body).getPropertyValue('--body') || 'system-ui, sans-serif';
}

async function toggleLightMode(isLight, saveToCloud = true) {
  const toggleEl = document.getElementById('lightModeToggle');
  if (toggleEl) toggleEl.checked = isLight;

  document.body.classList.toggle('light-mode', isLight);
  applyChartDefaults(isLight);
  // Keep the pre-paint theme script in sync (it reads '0' to mean dark)
  localStorage.setItem('ctrlset_light_mode', isLight ? '1' : '0');

  if (document.getElementById('view-progress').classList.contains('active')) {
    renderProgress();
  }

  // Cloud Sync Logic
  if (saveToCloud && currentUser) {
    try {
      await supabaseClient.from('user_settings').upsert({
        user_id: currentUser.id,
        light_mode: isLight ? '1' : '0'
      }, { onConflict: 'user_id' });
    } catch (err) {
      console.error("Failed to save theme to cloud:", err);
    }
  }
}

function triggerConfetti() {
  for (let i = 0; i < 50; i++) {
    const div = document.createElement('div');
    div.className = 'confetti';
    div.style.left = Math.random() * 100 + 'vw';
    div.style.backgroundColor = Math.random() > 0.5 ? 'var(--volt)' : (Math.random() > 0.5 ? '#0B0B0B' : 'var(--signal)');
    div.style.animationDelay = Math.random() * 2 + 's';
    document.body.appendChild(div);
    setTimeout(() => div.remove(), 3000);
  }
}

// Function to toggle password visibility safely
function togglePassword() {
  const pwdInput = document.getElementById('authPassword');
  const toggleIcon = document.getElementById('togglePasswordVisibility');
  
  if (pwdInput.type === 'password') {
    pwdInput.type = 'text';
    toggleIcon.textContent = 'HIDE';
  } else {
    pwdInput.type = 'password';
    toggleIcon.textContent = 'SHOW';
  }
}

function switchAuthView(targetView, email = '') {
  const welcomeView = document.getElementById('authWelcomeView');
  const formView = document.getElementById('authFormView');
  const successView = document.getElementById('authSuccessContainer'); // 👉 Added this
  const submitBtn = document.getElementById('authSubmitBtn');
  const subtitle = document.getElementById('authFormSubtitle');
  const errorEl = document.getElementById('authError');

  // Clear any old errors
  if (errorEl) errorEl.style.display = 'none';

  // Helper to safely hide all views
  const hideAllViews = () => {
    welcomeView.classList.remove('active-view');
    formView.classList.remove('active-view');
    if (successView) successView.classList.remove('active-view');
  };

  hideAllViews();

  setTimeout(() => {
    welcomeView.style.display = 'none';
    formView.style.display = 'none';
    if (successView) successView.style.display = 'none';

    if (targetView === 'welcome') {
      welcomeView.style.display = 'block';
      setTimeout(() => welcomeView.classList.add('active-view'), 10); 
    } 
    else if (targetView === 'login') {
      submitBtn.textContent = 'Sign in';
      submitBtn.onclick = handleLogin;
      subtitle.textContent = 'Sign in to continue';
      formView.style.display = 'block';
      setTimeout(() => formView.classList.add('active-view'), 10);
    } 
    else if (targetView === 'signup') {
      submitBtn.textContent = 'Create account';
      submitBtn.onclick = handleSignUp;
      subtitle.textContent = 'Create your ledger';
      formView.style.display = 'block';
      setTimeout(() => formView.classList.add('active-view'), 10);
    }
    // 👉 THE NEW SUCCESS STATE
    else if (targetView === 'success') {
      if (email) document.getElementById('sentEmailAddress').textContent = email;
      successView.style.display = 'block';
      setTimeout(() => successView.classList.add('active-view'), 10);
    }
  }, 300);
}

// ── Log tab alert strips ──────────────────────────────────────────────
// Up to three strips can be active (days since last session, readiness,
// recovery reminder). Show only the most important one and fold the rest
// behind a "+N" chip so the Start button stays near the top.
const ALERT_IDS = ['sessionAlert', 'readinessCard', 'recoveryReminderBanner'];
let alertsExpanded = false;

function layoutAlerts() {
  const active = ALERT_IDS.map(id => document.getElementById(id)).filter(el => el && el.style.display !== 'none');
  document.querySelectorAll('.alert-more').forEach(b => b.remove());

  ALERT_IDS.forEach(id => {
    const el = document.getElementById(id);
    if (el) el.classList.remove('folded');
  });
  active.forEach((el, i) => el.classList.toggle('folded', i > 0 && !alertsExpanded));

  if (active.length > 1) {
    const btn = document.createElement('button');
    btn.className = 'alert-more';
    btn.type = 'button';
    btn.textContent = alertsExpanded ? 'LESS' : `+${active.length - 1}`;
    btn.setAttribute('aria-label', alertsExpanded ? 'Show fewer alerts' : `Show ${active.length - 1} more alerts`);
    btn.onclick = e => { e.stopPropagation(); alertsExpanded = !alertsExpanded; layoutAlerts(); };
    active[0].appendChild(btn);
  } else {
    alertsExpanded = false;
  }
}

(function watchAlerts() {
  let queued = false;
  const observer = new MutationObserver(() => {
    if (queued) return;
    queued = true;
    Promise.resolve().then(() => { queued = false; layoutAlerts(); });
  });
  ALERT_IDS.forEach(id => {
    const el = document.getElementById(id);
    if (el) observer.observe(el, { attributes: true, attributeFilter: ['style'] });
  });
  layoutAlerts();
})();


// The floating dock (minimized timer pill + End session button) sits at the
// bottom, so toasts rise above it whenever either one is showing.
function isDockVisible() {
  return ['fabEndSession', 'miniTimerPill'].some(id => {
    const el = document.getElementById(id);
    return el && getComputedStyle(el).display !== 'none';
  });
}
