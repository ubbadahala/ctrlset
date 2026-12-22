let blockCount = 0;
let loadCount = 0;

const MUSCLE_CHOICES = ['', 'Chest', 'Back', 'Shoulders', 'Arms', 'Legs', 'Core', 'Full Body', 'Cardio'];

function muscleOptionsHtml(selected) {
  return MUSCLE_CHOICES
    .map(m => `<option value="${m}" ${(selected || '') === m ? 'selected' : ''}>${m || 'Muscle…'}</option>`).join('');
}

function addExerciseBlock(ex = {}) {
  blockCount++;
  const bid = blockCount;

  const block = document.createElement('div');
  block.className = 'ex exercise-block';
  block.id = 'exb-' + bid;
  block.innerHTML = `
    <div class="eh exercise-block-header">
      <div class="name-wrapper">
        <input class="ex-name" type="text" placeholder="Exercise name" value="${escapeAttr(ex.name || '')}"
          data-block="${bid}" data-field="name" autocomplete="off"
          oninput="onBlockNameInput(${bid}, this.value)"
          onfocus="onBlockNameInput(${bid}, this.value)"
          onkeydown="onExerciseNameKeydown(event, this)"
          onblur="validateExerciseNameField(this)">
      </div>
      <select class="tag-select ${ex.muscle ? '' : 'empty'}" data-block="${bid}" data-field="muscle" aria-label="Muscle group"
        onchange="onBlockMuscleChange(${bid})">
        ${muscleOptionsHtml(ex.muscle)}
      </select>
      <button class="btn-remove-block" onclick="removeExerciseBlock(${bid})" title="Remove exercise" aria-label="Remove exercise">✕</button>
    </div>
    <span class="pr-badge">NEW PR</span>
    <button class="ex-done" onclick="expandBlock(${bid})" aria-label="Expand exercise"><span id="done-${bid}"></span><span class="ex-done-a">EDIT ▾</span></button>
    <div class="lastrow">
      <div class="last" id="last-${bid}"></div>
      <div class="mv">
        <button class="mvb" data-dir="-1" onclick="moveExerciseBlock(${bid}, -1)" title="Move exercise up" aria-label="Move exercise up">↑</button>
        <button class="mvb" data-dir="1" onclick="moveExerciseBlock(${bid}, 1)" title="Move exercise down" aria-label="Move exercise down">↓</button>
      </div>
      <button class="history-peek-btn" onclick="peekHistoryBlock(${bid})" title="Recent history for this exercise">LOGS</button>
    </div>
    <div class="load-rows" id="loads-${bid}"></div>
    <button class="addset btn-add-load" onclick="addLoadRow(${bid})">+ Add set</button>
  `;
  document.getElementById('exercisesList').appendChild(block);

  // Add first load row (pre-filled if editing)
  addLoadRow(bid, ex);

  // Auto-fill muscle if known
  if (ex.name) {
    setTimeout(() => {
      applyExerciseAutoFill(bid, ex.name);
      onBlockMuscleChange(bid);
    }, 50);
  }
}

// One row = "N sets of R reps at W kg". Columns follow the mockup:
// sets × | kg | reps | change-vs-last pill (or AUTO) | ✓ | remove.
function addLoadRow(bid, ex = {}) {
  loadCount++;
  const lid = loadCount;
  const container = document.getElementById('loads-' + bid);
  if (!container) return;

  const row = document.createElement('div');
  row.className = 'set load-row';
  row.id = `load-${bid}-${lid}`;
  row.innerHTML = `
    <label class="i"><input type="number" inputmode="decimal" placeholder="1" data-field="sets" value="${ex.sets || ''}" aria-label="Sets"></label>
    <label class="f"><input type="number" inputmode="decimal" placeholder="0" data-field="weight" value="${ex.weight || ''}" step="0.5"
      oninput="updateDeltaLoad(${bid},${lid})" aria-label="Weight in kg"><small>kg</small></label>
    <label class="f"><input type="number" inputmode="decimal" placeholder="0" data-field="reps" value="${ex.reps || ''}"
      oninput="updateDeltaLoad(${bid},${lid})" aria-label="Reps"><small>reps</small></label>
    <button type="button" class="d plain" onclick="onDeltaSlotClick(${bid},${lid})"></button>
    <button class="chk btn-confirm" onclick="logSetLoad(${bid},${lid})" title="Log set" aria-label="Log set">✓</button>
    <button class="rm btn-icon-plain" onclick="removeLoadRow(${bid},${lid})" title="Remove row" aria-label="Remove row">✕</button>
  `;
  container.appendChild(row);
  const owner = document.getElementById('exb-' + bid);
  if (owner) owner.dataset.userOpen = '';
  updateDeltaLoad(bid, lid);
}

function removeLoadRow(bid, lid) {
  const row = document.getElementById(`load-${bid}-${lid}`);
  const container = document.getElementById('loads-' + bid);
  // Don't remove if it's the only load row
  if (container && container.querySelectorAll('.load-row').length <= 1) {
    toast('Each exercise needs at least one load row.');
    return;
  }
  if (row) row.remove();
}

// ── Reorder exercises ──
// Swaps a card with its neighbour (FLIP-animated) and keeps it in view.
function swapBlock(block, dir) {
  if (!block) return false;
  const other = dir < 0 ? block.previousElementSibling : block.nextElementSibling;
  if (!other) return false;

  const list = block.parentElement;
  const firstTop = block.getBoundingClientRect().top;
  const otherTop = other.getBoundingClientRect().top;

  if (dir < 0) list.insertBefore(block, other);
  else list.insertBefore(other, block);

  if (typeof gsap !== 'undefined') {
    gsap.from(block, { y: firstTop - block.getBoundingClientRect().top, duration: 0.3, ease: 'power2.out', clearProps: 'transform' });
    gsap.from(other, { y: otherTop - other.getBoundingClientRect().top, duration: 0.3, ease: 'power2.out', clearProps: 'transform' });
  }
  block.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  if (navigator.vibrate) navigator.vibrate(8);
  return true;
}

// Log tab: also re-save the draft so the order survives a reload.
function moveExerciseBlock(bid, dir) {
  if (swapBlock(document.getElementById('exb-' + bid), dir) && typeof saveDraft === 'function') saveDraft();
}

// Edit-workout sheet
function moveEditBlock(bid, dir) {
  swapBlock(document.getElementById('edit-exb-' + bid), dir);
}

// Disable ↑ on the first card and ↓ on the last, whatever changes the list.
// The edit sheet also shows "Exercise 2 of 5".
function updateMoveButtons(listId) {
  const list = document.getElementById(listId);
  if (!list) return;
  const blocks = [...list.querySelectorAll(':scope > .exercise-block')];
  blocks.forEach((b, i) => {
    const up = b.querySelector('.mvb[data-dir="-1"]');
    const down = b.querySelector('.mvb[data-dir="1"]');
    if (up) up.disabled = i === 0;
    if (down) down.disabled = i === blocks.length - 1;
    const pos = b.querySelector('.pos');
    if (pos) pos.textContent = `Exercise ${i + 1} of ${blocks.length}`;
  });
}
(function watchExerciseLists() {
  ['exercisesList', 'editExercisesList'].forEach(id => {
    const list = document.getElementById(id);
    if (!list) return;
    new MutationObserver(() => updateMoveButtons(id)).observe(list, { childList: true });
    updateMoveButtons(id);
  });
})();

function removeExerciseBlock(bid) {
  const block = document.getElementById('exb-' + bid);
  if (block) block.remove();
}

function onBlockNameInput(bid, value) {
  const inputEl = document.querySelector(`#exb-${bid} [data-field="name"]`);
  if (inputEl) showExerciseSuggestions(inputEl, value);
  applyExerciseAutoFill(bid, value);
}

// Auto-fills the muscle group + refreshes deltas for a known exercise name.
// Deliberately separate from showExerciseSuggestions so it can be called
// programmatically (e.g. Repeat Workout, session restore) without popping
// the suggestion dropdown open for a field the user never actually focused.
function applyExerciseAutoFill(bid, value) {
  const inputEl = document.querySelector(`#exb-${bid} [data-field="name"]`);
  const val = value.trim().toLowerCase();

  updateLastTimeLine(bid, value.trim());
  if (!val) { if (inputEl) clearInjuryWarning(inputEl); refreshBlockDeltas(bid); return; }

  const match = exercisesDB.find(ex => ex.name.toLowerCase() === val);

  if (inputEl) {
    if (match && match.injuryNote) showInjuryWarning(inputEl, match.injuryNote);
    else clearInjuryWarning(inputEl);
  }

  if (match && match.muscle) {
    const sel = document.querySelector(`#exb-${bid} [data-field="muscle"]`);
    if (sel && !sel.value) sel.value = match.muscle;
    onBlockMuscleChange(bid);
  }
  refreshBlockDeltas(bid);
}

function refreshBlockDeltas(bid) {
  document.querySelectorAll(`#loads-${bid} .load-row`).forEach(row => {
    const lid = row.id.split('-')[2];
    updateDeltaLoad(bid, lid);
  });
}

function onBlockMuscleChange(bid) {
  const sel = document.querySelector(`#exb-${bid} [data-field="muscle"]`);
  if (sel) sel.classList.toggle('empty', !sel.value);
}

// "Last time: 60 kg × 10, 10, 10 · best est. 1RM 80 kg"
function updateLastTimeLine(bid, name) {
  const el = document.getElementById('last-' + bid);
  if (!el) return;
  const key = (name || '').toLowerCase();
  const w = key ? workouts.find(x => x.exercises.some(e => e.name.toLowerCase() === key)) : null;
  if (!w) { el.textContent = ''; return; }

  const rows = w.exercises.filter(e => e.name.toLowerCase() === key);
  const groups = [];
  rows.forEach(r => {
    let g = groups.find(x => x.w === r.weight);
    if (!g) { g = { w: r.weight, reps: [] }; groups.push(g); }
    for (let i = 0; i < Math.max(1, r.sets); i++) g.reps.push(r.reps);
  });
  const best = Math.round(Math.max(...rows.map(r => calculate1RM(r.weight, r.reps))));
  el.textContent = `Last time: ${groups.map(g => `${g.w} kg × ${g.reps.join(', ')}`).join(' · ')} · best est. 1RM ${best} kg`;
}

// Same behavior as onBlockNameInput, but scoped to the edit-workout modal's
// blocks, which aren't keyed by the main logging flow's `bid` selectors.
function onEditBlockNameInput(inputEl) {
  showExerciseSuggestions(inputEl, inputEl.value);
  applyEditExerciseAutoFill(inputEl);
}

function applyEditExerciseAutoFill(inputEl) {
  const val = inputEl.value.trim().toLowerCase();
  if (!val) { clearInjuryWarning(inputEl); return; }
  const match = exercisesDB.find(ex => ex.name.toLowerCase() === val);

  if (match && match.injuryNote) showInjuryWarning(inputEl, match.injuryNote);
  else clearInjuryWarning(inputEl);

  if (!match || !match.muscle) return;
  const block = inputEl.closest('.exercise-block');
  const sel = block?.querySelector('[data-field="muscle"]');
  if (sel && !sel.value) sel.value = match.muscle;
}

// ── EXERCISE NAME PICK-FROM-LIST BEHAVIOR ──
// Shared by both the main logging block and the edit-workout modal block.
// Free typing still works (it filters/searches), but the final value is
// validated on blur against exercisesDB so typos don't silently become
// new, unmatched exercise names.

function showExerciseSuggestions(inputEl, query) {
  clearExerciseNameWarning(inputEl);
  const wrapper = inputEl.closest('.name-wrapper');
  if (!wrapper) return;
  let dropdown = wrapper.querySelector('.exercise-suggestions');
  if (!dropdown) {
    dropdown = document.createElement('div');
    dropdown.className = 'exercise-suggestions';
    wrapper.appendChild(dropdown);
  }

  const q = (query || '').trim().toLowerCase();
  const matches = (q
    ? exercisesDB.filter(ex => ex.name.toLowerCase().includes(q))
    : exercisesDB
  ).slice(0, 8);

  if (!matches.length) {
    dropdown.innerHTML = q
      ? `<div class="exercise-suggestion-empty">No match for "${escapeHtml(query.trim())}" — add it in Settings first</div>`
      : `<div class="exercise-suggestion-empty">No exercises yet — add some in Settings</div>`;
    dropdown.style.display = 'block';
    return;
  }

  dropdown.innerHTML = matches.map(ex => `
    <div class="exercise-suggestion-item" onmousedown="event.preventDefault(); selectExerciseSuggestion(this)" data-name="${escapeHtml(ex.name)}">
      <span>${escapeHtml(ex.name)}</span>
      ${ex.muscle ? `<span class="exercise-suggestion-muscle">${escapeHtml(ex.muscle)}</span>` : ''}
    </div>
  `).join('');
  dropdown.style.display = 'block';
}

function hideExerciseSuggestions(inputEl) {
  const dropdown = inputEl.closest('.name-wrapper')?.querySelector('.exercise-suggestions');
  if (dropdown) dropdown.style.display = 'none';
}

function selectExerciseSuggestion(itemEl) {
  const wrapper = itemEl.closest('.name-wrapper');
  const input = wrapper?.querySelector('[data-field="name"]');
  if (!input) return;

  input.value = itemEl.dataset.name;
  hideExerciseSuggestions(input);
  clearExerciseNameWarning(input);

  // Apply muscle-fill/delta refresh directly rather than dispatching a
  // synthetic 'input' event — dispatching would re-run the same oninput
  // handler that calls showExerciseSuggestions(), popping the dropdown
  // right back open immediately after we just closed it. (input.focus()
  // is intentionally skipped for the same reason — it re-triggers onfocus.
  // The field never actually lost focus: the suggestion item's mousedown
  // handler already calls preventDefault() to stop that from happening.)
  const bid = input.dataset.block;
  if (bid) applyExerciseAutoFill(bid, input.value);
  else applyEditExerciseAutoFill(input);
}

function onExerciseNameKeydown(e, inputEl) {
  if (e.key !== 'Enter') return;
  e.preventDefault();
  const firstItem = inputEl.closest('.name-wrapper')?.querySelector('.exercise-suggestion-item');
  if (firstItem) selectExerciseSuggestion(firstItem);
  else inputEl.blur(); // no match — triggers validation warning
}

function validateExerciseNameField(inputEl) {
  // Small delay so a suggestion click (onmousedown) registers before we
  // validate and hide the dropdown on blur.
  setTimeout(() => {
    hideExerciseSuggestions(inputEl);

    const val = inputEl.value.trim();
    if (!val) { clearExerciseNameWarning(inputEl); return; }

    const isKnown = exercisesDB.some(ex => ex.name.toLowerCase() === val.toLowerCase());
    if (isKnown) clearExerciseNameWarning(inputEl);
    else showExerciseNameWarning(inputEl, val);
  }, 150);
}

function showExerciseNameWarning(inputEl, val) {
  inputEl.classList.add('input-invalid');
  const block = inputEl.closest('.exercise-block');
  const header = inputEl.closest('.exercise-block-header');
  if (!block || !header) return;

  let warn = block.querySelector('.exercise-name-warning');
  if (!warn) {
    warn = document.createElement('div');
    warn.className = 'exercise-name-warning';
    header.insertAdjacentElement('afterend', warn);
  }
  warn.innerHTML = `"${escapeHtml(val)}" isn't in your list — <a href="#" onmousedown="event.preventDefault(); goAddExerciseInSettings('${escapeHtml(val).replace(/'/g, "\\'")}')">add it in Settings</a> first`;
}

function clearExerciseNameWarning(inputEl) {
  inputEl.classList.remove('input-invalid');
  const warn = inputEl.closest('.exercise-block')?.querySelector('.exercise-name-warning');
  if (warn) warn.remove();
}

// Shows a gentle caution (not an error/blocking state) when a selected
// exercise has an injury note flagged in Settings. Inserted as a sibling of
// the header row, same pattern as showExerciseNameWarning(), so it can
// coexist without overlapping the Sets/Reps/Kg labels below.
function showInjuryWarning(inputEl, note) {
  const block = inputEl.closest('.exercise-block');
  const header = inputEl.closest('.exercise-block-header');
  if (!block || !header) return;

  let warn = block.querySelector('.exercise-injury-warning');
  if (!warn) {
    warn = document.createElement('div');
    warn.className = 'exercise-injury-warning';
    header.insertAdjacentElement('afterend', warn);
  }
  warn.textContent = `Caution: ${note}`;
}

function clearInjuryWarning(inputEl) {
  const warn = inputEl.closest('.exercise-block')?.querySelector('.exercise-injury-warning');
  if (warn) warn.remove();
}

function goAddExerciseInSettings(name) {
  const settingsTabBtn = document.querySelector('.tab[onclick*="settings"]');
  switchTab('settings', settingsTabBtn);
  // switchTab() animates (2 x 0.18s) — wait past that, then open the
  // Exercise database sheet with the name pre-filled.
  setTimeout(() => {
    openModal('exerciseDbModal');
    const input = document.getElementById('newExerciseInput');
    if (!input) return;
    input.value = name;
    setTimeout(() => input.focus(), 350);
  }, 380);
}

function logSetLoad(bid, lid) {
  const block = document.getElementById('exb-' + bid);
  if (!block) return;
  const name = block.querySelector('[data-field="name"]').value.trim();
  const muscle = block.querySelector('[data-field="muscle"]')?.value || '';
  if (name) triggerSmartTimer(name, muscle);
  incrementSetCounterLoad(bid, lid);
  const isPR = checkSetPR(bid, lid, name);
  if (navigator.vibrate) navigator.vibrate(isPR ? [40, 60, 40, 60, 90] : 50);
  updateSessionVolume();
  maybeCollapseBlock(bid);
}

// ── PR celebration ──
// A logged set is a PR when its estimated 1RM beats everything you have
// saved for that exercise (and any better set already logged in this card).
// The very first time you ever log a lift there is nothing to beat, so no fanfare.
function bestE1RMFor(name) {
  const key = name.toLowerCase();
  let best = 0;
  workouts.forEach(w => w.exercises.forEach(e => {
    if (e.name.toLowerCase() === key) best = Math.max(best, calculate1RM(e.weight, e.reps));
  }));
  return best;
}

function checkSetPR(bid, lid, name) {
  const block = document.getElementById('exb-' + bid);
  const row = document.getElementById(`load-${bid}-${lid}`);
  if (!block || !row || !name) return false;
  const weight = parseFloat(row.querySelector('[data-field="weight"]').value) || 0;
  const reps = parseFloat(row.querySelector('[data-field="reps"]').value) || 0;
  if (weight <= 0 || reps <= 0) return false;

  const prior = bestE1RMFor(name);
  if (!prior) return false;
  const e1rm = calculate1RM(weight, reps);
  const bar = Math.max(prior, parseFloat(block.dataset.prBest || '0'));
  if (e1rm <= bar) return false;

  block.dataset.prBest = e1rm;
  block.classList.add('has-pr');
  row.classList.remove('pr-flash');
  void row.offsetWidth;
  row.classList.add('pr-flash');
  toast(`New PR: ${name}, est. 1RM ${Math.round(e1rm)} kg`, '🏆');
  return true;
}

// ── Auto-collapse finished exercises ──
// A card is done when every row has been ticked at least as many times as
// its "sets" number. It folds to a one-line summary; tap to reopen.
function isBlockDone(block) {
  const rows = [...block.querySelectorAll('.load-row')];
  if (!rows.length) return false;
  return rows.every(r => {
    const need = Math.max(1, parseFloat(r.querySelector('[data-field="sets"]').value) || 1);
    const got = parseInt(r.querySelector('.set-counter')?.dataset.sets || '0');
    return got >= need;
  });
}

function maybeCollapseBlock(bid) {
  const block = document.getElementById('exb-' + bid);
  if (!block || block.classList.contains('collapsed') || block.dataset.userOpen === '1') return;
  if (!isBlockDone(block)) return;
  setTimeout(() => collapseBlock(bid), 700); // let the ✓ pop and PR flash play first
}

function collapseBlock(bid) {
  const block = document.getElementById('exb-' + bid);
  if (!block || !isBlockDone(block)) return;
  let sets = 0, vol = 0;
  block.querySelectorAll('.load-row').forEach(r => {
    const s = Math.max(1, parseFloat(r.querySelector('[data-field="sets"]').value) || 1);
    const reps = parseFloat(r.querySelector('[data-field="reps"]').value) || 0;
    const kg = parseFloat(r.querySelector('[data-field="weight"]').value) || 0;
    sets += s; vol += s * reps * kg;
  });
  const label = document.getElementById('done-' + bid);
  if (label) label.textContent = `✓ ${sets} set${sets === 1 ? '' : 's'} · ${Math.round(vol).toLocaleString()} kg${block.classList.contains('has-pr') ? ' · PR' : ''}`;
  block.classList.add('collapsed');
}

function expandBlock(bid) {
  const block = document.getElementById('exb-' + bid);
  if (!block) return;
  block.classList.remove('collapsed');
  block.dataset.userOpen = '1';
}

function incrementSetCounterLoad(bid, lid) {
  const btn = document.querySelector(`#load-${bid}-${lid} .btn-confirm`);
  if (!btn) return;
  let badge = btn.querySelector('.set-counter');
  if (!badge) {
    badge = document.createElement('span');
    badge.className = 'set-counter';
    btn.appendChild(badge);
  }
  btn.classList.add('on');
  btn.classList.remove('pop');
  void btn.offsetWidth; // restart the animation on every tap
  btn.classList.add('pop');
  const current = parseInt(badge.dataset.sets || '0') + 1;
  badge.dataset.sets = current;
  badge.textContent = `S${current}`;
}

// The 4th column of a set row: a change-vs-last pill once weight is entered,
// or an AUTO (suggest weight) button while it is still empty.
function updateDeltaLoad(bid, lid) {
  const block = document.getElementById('exb-' + bid);
  const row = document.getElementById(`load-${bid}-${lid}`);
  if (!block || !row) return;
  const slot = row.querySelector('.d');
  if (!slot) return;

  const name = block.querySelector('[data-field="name"]').value.trim();
  const reps = parseFloat(row.querySelector('[data-field="reps"]').value) || 0;
  const weight = parseFloat(row.querySelector('[data-field="weight"]').value) || 0;

  const plain = () => { slot.className = 'd plain'; slot.innerHTML = ''; slot.title = ''; };

  if (!weight) {
    if (name) { slot.className = 'd wand'; slot.textContent = 'AUTO'; slot.title = 'Suggest a weight from your history'; }
    else plain();
    return;
  }

  const recentWorkout = name ? workouts.find(w => w.exercises.some(e => e.name.toLowerCase() === name.toLowerCase())) : null;
  if (!recentWorkout) return plain();

  const best = bestSetInWorkout(recentWorkout, name);
  const wDiff = Math.round((weight - best.weight) * 100) / 100;
  const rDiff = reps ? reps - best.reps : 0;
  const sgn = v => (v > 0 ? '+' : '');

  slot.title = `Compared with ${best.weight} kg × ${best.reps} last time`;
  let main, second = '', dir;
  if (wDiff !== 0) { main = `${sgn(wDiff)}${wDiff}kg`; dir = wDiff; if (rDiff !== 0) second = `${sgn(rDiff)}${rDiff}r`; }
  else if (rDiff !== 0) { main = `${sgn(rDiff)}${rDiff}r`; dir = rDiff; }
  else { main = '= last'; dir = 0; }

  slot.className = 'd plain ' + (dir > 0 ? 'up' : dir < 0 ? 'dn' : 'eq');
  slot.innerHTML = `<span>${main}</span>${second ? `<span>${second}</span>` : ''}`;
}

function onDeltaSlotClick(bid, lid) {
  const row = document.getElementById(`load-${bid}-${lid}`);
  if (!row) return;
  if (!(parseFloat(row.querySelector('[data-field="weight"]').value) > 0)) predictLoadBlock(bid, lid);
}

function predictLoadBlock(bid, lid) {
  const block = document.getElementById('exb-' + bid);
  const row = document.getElementById(`load-${bid}-${lid}`);
  if (!block || !row) return;

  const name = block.querySelector('[data-field="name"]').value.trim();
  if (!name) return toast('Enter exercise name first!');

  const weightInput = row.querySelector('[data-field="weight"]');
  
  // THE FIX: Find workouts containing the exercise, then map them to only their best set
  const historyWorkouts = workouts.filter(w => w.exercises.some(e => e.name.toLowerCase() === name.toLowerCase()));
    
  if (!historyWorkouts.length) return toast('No history found. Set your own baseline!');

  const historyBestSets = historyWorkouts.map(w => {
    return w.exercises
      .filter(e => e.name.toLowerCase() === name.toLowerCase())
      .reduce((a, b) => calculate1RM(a.weight, a.reps) >= calculate1RM(b.weight, b.reps) ? a : b);
  });

  const last = historyBestSets[0]; // Now this correctly points to the PR set of your last session!
  let suggestion = last.weight;
  let statusMsg = '', statusColor = 'var(--volt)';

  const stagnant = isStagnant(historyBestSets);
    
  if (stagnant) {
    suggestion = Math.floor((last.weight * 0.9) * 2) / 2;
    statusMsg = `Stagnation detected. Deloading to ${suggestion}kg.`;
    statusColor = 'var(--warn)';
  } else if (last.reps >= 8) {
    const isLeg = last.muscle === 'Legs' ||
      ['legs','quads','glutes','hamstrings','squat','leg press','calf'].some(m => name.toLowerCase().includes(m));
    suggestion += isLeg ? 5 : 2.5;
    statusMsg = `Target hit! Increasing to ${suggestion}kg.`;
    statusColor = 'var(--go)';
  } else {
    statusMsg = `Stay at ${suggestion}kg, aim for 8+ reps.`;
    statusColor = 'var(--muted)';
  }

  weightInput.value = suggestion;
  updateDeltaLoad(bid, lid);
  (weightInput.closest('.f') || weightInput).animate([
    { boxShadow: `0 0 0 4px ${statusColor}`, transform: 'scale(1.05)' },
    { boxShadow: '0 0 0 0 transparent', transform: 'scale(1)' }
  ], { duration: 500, easing: 'ease-out' });
  toast(statusMsg);
}

function collectExercises() {
  // Read all exercise blocks; each block can have multiple load rows
  const blocks = document.querySelectorAll('#exercisesList .exercise-block'); // DOM order = saved order
  const result = [];
  blocks.forEach(block => {
    const name = block.querySelector('[data-field="name"]').value.trim();
    const muscle = block.querySelector('[data-field="muscle"]')?.value || '';
    if (!name) return;
    block.querySelectorAll('.load-row').forEach(row => {
      result.push({
        name,
        muscle,
        sets: parseFloat(row.querySelector('[data-field="sets"]').value) || 0,
        reps: parseFloat(row.querySelector('[data-field="reps"]').value) || 0,
        weight: parseFloat(row.querySelector('[data-field="weight"]').value) || 0,
      });
    });
  });
  return result;
}

function openRepeatWorkoutModal() {
  if (!workouts.length) return toast('No past workouts to repeat yet!');

  // Unique workout names, ordered by most recent use (workouts is already newest-first)
  const seen = new Set();
  const names = [];
  workouts.forEach(w => {
    if (!seen.has(w.name)) { seen.add(w.name); names.push(w.name); }
  });

  document.getElementById('repeatWorkoutPicker').innerHTML =
    names.map(n => `<option value="${n}">${n}</option>`).join('');
  const overlay = document.getElementById('repeatWorkoutOverlay');
  overlay.classList.add('active');
  lockBodyScroll('repeatWorkoutOverlay');
  _gsapOpenOverlay(overlay);
}

function dismissRepeatWorkoutModal() {
  const overlay = document.getElementById('repeatWorkoutOverlay');
  unlockBodyScroll('repeatWorkoutOverlay');
  _gsapCloseOverlay(overlay, () => overlay.classList.remove('active'));
}

// Rebuilds the exercise blocks from a past workout: sets/reps carry over,
// weights start blank so today's numbers are entered on purpose.
function applyRoutineSource(source) {
  document.getElementById('wName').value = source.name;
  // Date is intentionally left as-is (today, or the running session's date).
  document.getElementById('exercisesList').innerHTML = '';
  blockCount = 0; loadCount = 0;

  const grouped = {};
  source.exercises.forEach(e => {
    const key = e.name.toLowerCase();
    if (!grouped[key]) grouped[key] = { name: e.name, muscle: e.muscle, loads: [] };
    grouped[key].loads.push({ sets: e.sets, reps: e.reps, weight: '' });
  });

  Object.values(grouped).forEach(group => {
    addExerciseBlock({ name: group.name, muscle: group.muscle });
    const bid = blockCount;
    const loadContainer = document.getElementById('loads-' + bid);
    if (loadContainer) loadContainer.innerHTML = '';
    group.loads.forEach(load => addLoadRow(bid, load));
  });
  renderRoutineChips();
}

function loadRepeatWorkout() {
  const name = document.getElementById('repeatWorkoutPicker').value;
  if (!name) return;

  // workouts is sorted newest-first, so the first match is the most recent
  // workout with this name.
  const source = workouts.find(w => w.name === name);
  if (!source) return;

  dismissRepeatWorkoutModal();
  confirmReplaceThen(() => {
    setCustomNameMode(false);
    applyRoutineSource(source);
    toast(`Loaded "${source.name}". Set today's weights.`, '💪');
  });
}

// Warn before clobbering exercises already entered (running session or typed weights)
function confirmReplaceThen(apply) {
  if (sessionStartTime || hasEnteredWeights()) {
    showConfirm({
      icon: '⚠️',
      title: 'Replace current exercises?',
      body: 'You have numbers entered already. Loading a routine will replace them.',
      confirmLabel: 'Replace',
      danger: true,
      onConfirm: apply
    });
  } else {
    apply();
  }
}

function hasEnteredWeights() {
  return [...document.querySelectorAll('#exercisesList [data-field="weight"]')].some(i => parseFloat(i.value) > 0);
}

// ── Routine chips + the big Start button ──
let customNameMode = false;

function setCustomNameMode(on) {
  customNameMode = !!on;
  document.getElementById('customNameRow').style.display = customNameMode ? 'block' : 'none';
}

function toggleCustomName(force) {
  setCustomNameMode(force === undefined ? !customNameMode : force);
  renderRoutineChips();
  if (customNameMode) {
    const input = document.getElementById('wName');
    input.focus();
    input.select();
  }
}

function onWorkoutNameInput() {
  renderRoutineChips();
  if (sessionStartTime) updateLastSessionInfo(document.getElementById('wName').value.trim());
}

function renderRoutineChips() {
  const wrap = document.getElementById('routineChips');
  if (!wrap) return;
  const cur = (document.getElementById('wName').value || '').trim().toLowerCase();
  const all = recentRoutineNames(workouts, 60);

  let names = all.slice(0, 3);
  const curInAll = all.find(n => n.toLowerCase() === cur);
  if (cur && curInAll && !names.some(n => n.toLowerCase() === cur)) names = [curInAll, ...names.slice(0, 2)];

  wrap.innerHTML =
    names.map(n => `<button class="chip ${n.toLowerCase() === cur && !customNameMode ? 'on' : ''}" data-name="${escapeAttr(n)}" onclick="selectRoutine(this.dataset.name)">${escapeHtml(n)}</button>`).join('') +
    (all.length > 3 ? `<button class="chip" onclick="openRepeatWorkoutModal()">More…</button>` : '') +
    `<button class="chip ${customNameMode ? 'on' : ''}" onclick="toggleCustomName()">+ New</button>` +
    `<button class="chip" onclick="openRestDayModal()">+ Rest day</button>`;

  updateGoButton();
}

function selectRoutine(name) {
  const cur = (document.getElementById('wName').value || '').trim().toLowerCase();
  if (name.toLowerCase() === cur && !customNameMode) return;
  const source = workouts.find(w => w.name === name);
  confirmReplaceThen(() => {
    setCustomNameMode(false);
    if (source) applyRoutineSource(source);
    else { document.getElementById('wName').value = name; renderRoutineChips(); }
    if (sessionStartTime) updateLastSessionInfo(name);
  });
}

function updateGoButton() {
  const k = document.getElementById('goK');
  const w = document.getElementById('goW');
  if (!k || !w) return;
  if (sessionStartTime) { k.textContent = 'Session live · tap to finish'; return; }

  const name = (document.getElementById('wName').value || '').trim();
  if (!name) { k.textContent = 'Pick a routine'; w.textContent = 'Start Session'; return; }

  const last = workouts.find(x => x.name.toLowerCase() === name.toLowerCase());
  const isNext = suggestNextRoutine(workouts).toLowerCase() === name.toLowerCase();
  k.textContent = last
    ? (isNext ? `Up next · repeat ${formatShortDate(last.date)}` : `Last done ${formatShortDate(last.date)}`)
    : 'New routine';
  w.textContent = `Start ${name}`;
}

// After data loads (or a workout is saved), pre-select the routine that is
// due next — but never overwrite a draft, a running session, or typed work.
function autoSelectUpNext() {
  if (sessionStartTime || localStorage.getItem('ctrlset_draft')) return;
  if ((document.getElementById('wName').value || '').trim()) return;
  const typed = [...document.querySelectorAll('#exercisesList [data-field="name"]')].some(i => i.value.trim());
  if (typed) return;
  const name = suggestNextRoutine(workouts);
  const source = name && workouts.find(w => w.name === name);
  if (source) applyRoutineSource(source);
}

function getUnknownExerciseNames(names) {
  const unique = [...new Set(names.filter(Boolean))];
  return unique.filter(n => !exercisesDB.some(ex => ex.name.toLowerCase() === n.toLowerCase()));
}

function flagUnknownExerciseInputs(containerSelector, unknownNames) {
  document.querySelectorAll(`${containerSelector} [data-field="name"]`).forEach(input => {
    const val = input.value.trim();
    if (val && unknownNames.some(n => n.toLowerCase() === val.toLowerCase())) {
      showExerciseNameWarning(input, val);
    }
  });
}

async function saveWorkout(durationMins) {
  const name = document.getElementById('wName').value.trim();
  const date = document.getElementById('wDate').value;
  if (!name || !date) return toast('Add a name and date!');
  const exercises = collectExercises();
  if (exercises.some(e => !e.name)) return toast('Please name all your exercises before saving!');
  if (!exercises.length) return toast('Add at least one exercise!');

  const unknownNames = getUnknownExerciseNames(exercises.map(e => e.name));
  if (unknownNames.length) {
    flagUnknownExerciseInputs('#exercisesList', unknownNames);
    return toast(`Add "${unknownNames.join('", "')}" in Settings before saving.`);
  }

  if (!currentUser) return toast('Not logged in!');
  toast('Saving to cloud…', '☁️');

  const previousUnlockedIds = getUnlockedAchievementIds();

  const currentVolume = exercises.reduce((a, e) => a + (e.sets * e.reps * e.weight), 0);
  const maxVolume = workouts.reduce((max, w) => {
    const v = w.exercises.reduce((a, e) => a + (e.sets * e.reps * e.weight), 0);
    return v > max ? v : max;
  }, 0);
  const isVolumePR = currentVolume > maxVolume && workouts.length > 0;

  const muscleCounts = {};
  exercises.forEach(e => { if (e.muscle) muscleCounts[e.muscle] = (muscleCounts[e.muscle] || 0) + 1; });
  const primaryMuscle = Object.keys(muscleCounts).sort((a,b) => muscleCounts[b]-muscleCounts[a])[0] || '';
  const notesStr = document.getElementById('wNotes').value.trim();

  try {
    // 1. Build dictionary from existing cloud exercises (NEW CODE HERE)
    const exerciseIdMap = {};
    exercisesDB.forEach(ex => {
        if (ex.id) exerciseIdMap[ex.name.toLowerCase()] = ex.id;
    });

    // 2. Insert Workout parent record
    const { data: dbWorkout, error: wErr } = await supabaseClient
      .from('workouts')
      .insert({
        user_id: currentUser.id,
        name: name,
        workout_date: date,
        duration_minutes: durationMins || 0,
        primary_muscle: primaryMuscle,
        notes: notesStr
      })
      .select()
      .single();

    if (wErr) throw wErr;

    // 3. Insert Sets (NEW CODE ADDED HERE)
    const setsToInsert = exercises.map((e, idx) => ({
      workout_id: dbWorkout.id,
      exercise_id: exerciseIdMap[e.name.toLowerCase()] || null, // <-- Links the ID!
      exercise_name: e.name,
      muscle_group: e.muscle,
      sets: e.sets,
      reps: e.reps,
      weight_kg: e.weight,
      set_order: idx
    }));

    const { error: setsErr } = await supabaseClient.from('workout_sets').insert(setsToInsert);
    if (setsErr) throw setsErr;

    // 4. Update Local UI immediately
    const newWorkout = {
      id: dbWorkout.id,
      name, date, duration: durationMins || 0, muscle: primaryMuscle, notes: notesStr, exercises
    };
    workouts.unshift(newWorkout);
    
    updateStats();
    refreshWorkoutNameDB();
    renderHistory();
    checkForNewAchievements(previousUnlockedIds);
    renderReadinessCard();
    if (isVolumePR) triggerConfetti();
    
    clearInterval(sessionClockInterval);
    sessionClockInterval = null;
    sessionStartTime = null;
    setSessionUI(false);

    showRecap(newWorkout, isVolumePR);

    document.getElementById('wName').value = '';
    document.getElementById('wNotes').value = '';
    document.getElementById('exercisesList').innerHTML = '';
    blockCount = 0; loadCount = 0;
    addExerciseBlock();
    document.getElementById('fabEndSession').style.display = 'none';
    localStorage.removeItem('ctrlset_draft');
    setCustomNameMode(false);
    renderRoutineChips();
    autoSelectUpNext();

  } catch (err) {
    console.error(err);
    toast("Database error. Workout not saved.");
  }
}

function updateSessionVolume() {
  const el = document.getElementById('sessionVolDisplay');
  if (!el || !sessionStartTime) return;
  const exercises = collectExercises();
  const vol = exercises.reduce((a, e) => a + e.sets * e.reps * e.weight, 0);
  el.textContent = `${Math.round(vol).toLocaleString()} kg`;
}

function updateLastSessionInfo(workoutName) {
  const bar = document.getElementById('lastSessionBar');
  if (!bar) return;
  if (!workoutName) { bar.classList.remove('visible'); return; }
  const prev = workouts.find(w => w.name.toLowerCase() === workoutName.toLowerCase());
  if (!prev) { bar.classList.remove('visible'); return; }
  const vol = prev.exercises.reduce((a, e) => a + e.sets * e.reps * e.weight, 0);
  const daysAgo = Math.round((Date.now() - new Date(prev.date + 'T00:00:00')) / 86400000);
  const daysStr = daysAgo === 0 ? 'today' : daysAgo === 1 ? 'yesterday' : `${daysAgo}d ago`;
  bar.innerHTML = `Last: <strong>${daysStr}</strong> · <strong>${Math.round(vol).toLocaleString()} kg</strong>`;
  bar.classList.add('visible');
}

let editBlockCount = 0;
let editLoadCount = 0;

function openEditWorkout(id) {
  const w = workouts.find(x => x.id === id);
  if (!w) return;
  editingWorkoutId = id;

  document.getElementById('editWName').value = w.name || '';
  document.getElementById('editWDate').value = w.date || '';
  document.getElementById('editWDuration').value = w.duration || '';
  document.getElementById('editWNotes').value = w.notes || '';

  const list = document.getElementById('editExercisesList');
  list.innerHTML = '';
  editBlockCount = 0;
  editLoadCount = 0;

  // Group flat data into blocks for the UI
  const grouped = {};
  w.exercises.forEach(e => {
    const key = e.name.toLowerCase();
    if (!grouped[key]) grouped[key] = { name: e.name, muscle: e.muscle, loads: [] };
    grouped[key].loads.push({ sets: e.sets, reps: e.reps, weight: e.weight });
  });

  Object.values(grouped).forEach(group => addEditExerciseBlock(group));

  openModal('editWorkoutModal');
}

function addEditExerciseBlock(group = {}) {
  editBlockCount++;
  const bid = editBlockCount;

  const block = document.createElement('div');
  block.className = 'ex exercise-block';
  block.id = 'edit-exb-' + bid;
  block.innerHTML = `
    <div class="eh exercise-block-header">
      <div class="name-wrapper">
        <input class="ex-name" type="text" placeholder="Exercise name" value="${escapeAttr(group.name || '')}"
          data-field="name" autocomplete="off"
          oninput="onEditBlockNameInput(this)"
          onfocus="onEditBlockNameInput(this)"
          onkeydown="onExerciseNameKeydown(event, this)"
          onblur="validateExerciseNameField(this)">
      </div>
      <select class="tag-select ${group.muscle ? '' : 'empty'}" data-field="muscle" aria-label="Muscle group"
        onchange="this.classList.toggle('empty', !this.value)">
        ${muscleOptionsHtml(group.muscle)}
      </select>
      <button class="btn-remove-block" onclick="document.getElementById('edit-exb-${bid}').remove()" title="Remove exercise" aria-label="Remove exercise">✕</button>
    </div>
    <div class="lastrow">
      <div class="last pos"></div>
      <div class="mv">
        <button class="mvb" data-dir="-1" onclick="moveEditBlock(${bid}, -1)" title="Move exercise up" aria-label="Move exercise up">↑</button>
        <button class="mvb" data-dir="1" onclick="moveEditBlock(${bid}, 1)" title="Move exercise down" aria-label="Move exercise down">↓</button>
      </div>
    </div>
    <div class="load-rows" id="edit-loads-${bid}"></div>
    <button class="addset btn-add-load" onclick="addEditLoadRow(${bid})">+ Add set</button>
  `;
  document.getElementById('editExercisesList').appendChild(block);

  if (group.loads && group.loads.length > 0) {
    group.loads.forEach(load => addEditLoadRow(bid, load));
  } else {
    addEditLoadRow(bid, {}); // Initialize empty row for new block
  }
}

function addEditLoadRow(bid, loadData = {}) {
  editLoadCount++;
  const lid = editLoadCount;
  const container = document.getElementById('edit-loads-' + bid);
  if (!container) return;

  const row = document.createElement('div');
  row.className = 'set load-row';
  row.id = `edit-load-${bid}-${lid}`;
  row.innerHTML = `
    <label class="i"><input type="number" inputmode="decimal" placeholder="1" data-field="sets" value="${loadData.sets || ''}" aria-label="Sets"></label>
    <label class="f"><input type="number" inputmode="decimal" placeholder="0" data-field="weight" value="${loadData.weight || ''}" step="0.5" aria-label="Weight in kg"><small>kg</small></label>
    <label class="f"><input type="number" inputmode="decimal" placeholder="0" data-field="reps" value="${loadData.reps || ''}" aria-label="Reps"><small>reps</small></label>
    <button class="rm btn-icon-plain" onclick="document.getElementById('edit-load-${bid}-${lid}').remove()" title="Remove row" aria-label="Remove row">✕</button>
  `;
  container.appendChild(row);
}

async function saveEditedWorkout() {
  const name = document.getElementById('editWName').value.trim();
  const date = document.getElementById('editWDate').value;
  const duration = parseInt(document.getElementById('editWDuration').value) || 0;
  const notes = document.getElementById('editWNotes').value.trim();
  if (!name || !date || !currentUser) return toast('Name, date, and login required!');

  // Flatten blocks into array
  const exercises = [];
  document.querySelectorAll('#editExercisesList .exercise-block').forEach(block => {
    const exName = block.querySelector('[data-field="name"]').value.trim();
    const muscle = block.querySelector('[data-field="muscle"]')?.value || '';
    if (!exName) return;

    block.querySelectorAll('.load-row').forEach(row => {
      const sets = parseFloat(row.querySelector('[data-field="sets"]').value) || 0;
      const reps = parseFloat(row.querySelector('[data-field="reps"]').value) || 0;
      const weight = parseFloat(row.querySelector('[data-field="weight"]').value) || 0;
      if (sets > 0 || reps > 0 || weight > 0) {
        exercises.push({ name: exName, muscle, sets, reps, weight });
      }
    });
  });

  if (!exercises.length) return toast('Add at least one valid load entry!');

  const unknownNames = getUnknownExerciseNames(exercises.map(e => e.name));
  if (unknownNames.length) {
    flagUnknownExerciseInputs('#editExercisesList', unknownNames);
    return toast(`Add "${unknownNames.join('", "')}" in Settings before saving.`);
  }

  toast('Updating cloud…', '☁️');

  try {
    // 1. Build dictionary from existing cloud exercises (NEW CODE HERE)
    const exerciseIdMap = {};
    exercisesDB.forEach(ex => {
        if (ex.id) exerciseIdMap[ex.name.toLowerCase()] = ex.id;
    });

    // 2. Update the parent workout
    const { error: wErr } = await supabaseClient
      .from('workouts')
      .update({ name, workout_date: date, duration_minutes: duration, notes })
      .eq('id', editingWorkoutId);
    if (wErr) throw wErr;

    // 3. Delete old sets
    await supabaseClient.from('workout_sets').delete().eq('workout_id', editingWorkoutId);

    // 4. Insert new sets (NEW CODE ADDED HERE)
    const setsToInsert = exercises.map((e, idx) => ({
      workout_id: editingWorkoutId,
      exercise_id: exerciseIdMap[e.name.toLowerCase()] || null, // <-- Links the ID!
      exercise_name: e.name, 
      muscle_group: e.muscle,
      sets: e.sets, 
      reps: e.reps, 
      weight_kg: e.weight, 
      set_order: idx
    }));
    const { error: setsErr } = await supabaseClient.from('workout_sets').insert(setsToInsert);
    if (setsErr) throw setsErr;

    // 5. Refresh Data
    await syncDataFromSupabase();
    closeModal('editWorkoutModal');
    toast('Workout updated', '✅');
  } catch (err) {
    console.error(err);
    toast('Error updating workout.');
  }
}

let editingRecoveryDate = null;

function deleteEditedRecovery() {
  const date = editingRecoveryDate;
  if (!date) return;
  closeModal('editRecoveryModal');
  setTimeout(() => removeRecoveryLog(date), 250); // let the sheet finish closing first
}

function openEditRecovery(date) {
  const r = recoveryLogs.find(x => x.date === date);
  if (!r) return;
  editingRecoveryDate = date;

  document.getElementById('editRDate').value = r.date;
  document.getElementById('editRSleep').value = r.sleep || '';
  document.getElementById('editRProtein').value = r.protein || '';
  document.getElementById('editRBodyweight').value = r.bodyweight || '';
  document.getElementById('editRZinc').checked = r.zinc || false;
  document.getElementById('editRCreatine').checked = r.creatine || false;
  const soreness = r.soreness || 5;
  document.getElementById('editRSoreness').value = soreness;
  document.getElementById('editSorenessVal').textContent = soreness;

  openModal('editRecoveryModal');
}

async function saveEditedRecovery() {
  const date = document.getElementById('editRDate').value;
  if (!date || !currentUser) return toast('Date and login required!');

  const idx = recoveryLogs.findIndex(r => r.date === editingRecoveryDate);
  if (idx === -1) return toast('Entry not found locally!');
  const logId = recoveryLogs[idx].id;

  try {
    const { error } = await supabaseClient
      .from('recovery_logs')
      .update({
        log_date: date,
        sleep_hours: parseFloat(document.getElementById('editRSleep').value) || null,
        protein_g: parseFloat(document.getElementById('editRProtein').value) || null,
        bodyweight_kg: parseFloat(document.getElementById('editRBodyweight').value) || null,
        zinc: document.getElementById('editRZinc').checked,
        creatine: document.getElementById('editRCreatine').checked,
        soreness: parseInt(document.getElementById('editRSoreness').value) || 5
      })
      .eq('id', logId);

    if (error) throw error;
    
    await syncDataFromSupabase();
    closeModal('editRecoveryModal');
    toast('Check-in updated', '✅');
  } catch (err) {
    console.error(err);
    toast('Error updating recovery log.');
  }
}
