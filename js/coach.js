// ═══════════════════════════════════════════════════════════════════════
// Coach — on-device insights and suggestions for the upcoming session.
//
// Everything here is rule-based and runs locally on your own training log:
// nothing is sent anywhere. The top half is pure logic (no DOM) so it can be
// unit tested; the bottom half renders the card on the Log tab.
// ═══════════════════════════════════════════════════════════════════════

const COACH_LEG_HINTS = ['legs', 'quads', 'glutes', 'hamstrings', 'squat', 'leg press', 'calf'];

function isLegLift(name, muscle) {
  return muscle === 'Legs' || COACH_LEG_HINTS.some(m => String(name).toLowerCase().includes(m));
}

function daysBetween(fromStr, toStr) {
  return Math.round((new Date(toStr + 'T00:00:00') - new Date(fromStr + 'T00:00:00')) / 86400000);
}

// Round DOWN to a loadable step (never round a reduction back up).
function floorLoad(w) {
  const step = w >= 30 ? 2.5 : 0.5;
  return Math.floor(w / step) * step;
}

// ── Per-exercise progression ──────────────────────────────────────────
// Same rules as the AUTO button on a set row:
//  • stuck on one weight for 3+ sessions  -> deload ~10% (the real run length is reported)
//  • last best set reached 8+ reps        -> add weight (5 kg legs, 2.5 kg otherwise), aim for 8
//  • otherwise                            -> hold the weight and earn one more rep
// `list` is the workouts array, newest first.
function suggestForExercise(name, list) {
  const key = String(name || '').trim().toLowerCase();
  if (!key) return null;
  const hist = list.filter(w => w.exercises.some(e => e.name.toLowerCase() === key));
  if (!hist.length) return null;

  const best = hist.map(w => bestSetInWorkout(w, name)); // one best set per session, newest first
  const last = best[0];
  let weight = last.weight, reps = last.reps, kind = 'hold', note, sessions = 0;

  if (isStagnant(best)) {
    weight = Math.floor(last.weight * 0.9 * 2) / 2;
    kind = 'deload';
    sessions = plateauSessions(best);
    note = `Stuck at ${last.weight} kg for ${sessions} sessions`;
  } else if (last.reps >= 8) {
    weight = last.weight + (isLegLift(name, last.muscle) ? 5 : 2.5);
    reps = 8;
    kind = 'up';
    note = `Hit ${last.reps} reps at ${last.weight} kg`;
  } else {
    reps = last.reps + 1;
    note = `Got ${last.reps} at ${last.weight} kg, earn 8+`;
  }

  const priorBest1RM = Math.max(...best.map(b => calculate1RM(b.weight, b.reps)));
  return {
    name: last.name, muscle: last.muscle || '',
    weight, reps, kind, note, sessions,
    lastWeight: last.weight, lastReps: last.reps,
    pr: kind !== 'deload' && calculate1RM(weight, reps) > priorBest1RM,
    priorBest1RM: Math.round(priorBest1RM)
  };
}

// How much lighter to go today. Time off and fatigue both lower the plan.
function coachLoadFactor(layoffDays, readiness) {
  let factor = 1;
  const why = [];
  if (layoffDays >= 28) { factor = 0.85; why.push(`${layoffDays} days away`); }
  else if (layoffDays >= 14) { factor = 0.9; why.push(`${layoffDays} days away`); }
  if (readiness && readiness.hasSignal && readiness.level === 'fatigued') {
    factor = Math.min(factor, 0.9);
    why.push('fatigue flags');
  }
  return { factor, why };
}

// Muscle groups trained in the last 30 days but not in the last 7.
function coachMuscleGaps(list, todayStr) {
  const lastSeen = {};
  list.forEach(w => {
    const d = daysBetween(w.date, todayStr);
    if (d < 0 || d > 30) return;
    w.exercises.forEach(e => {
      if (!e.muscle) return;
      if (lastSeen[e.muscle] === undefined || d < lastSeen[e.muscle]) lastSeen[e.muscle] = d;
    });
  });
  return Object.entries(lastSeen)
    .filter(([, d]) => d >= 7)
    .sort((a, b) => b[1] - a[1])
    .map(([muscle, days]) => ({ muscle, days }));
}

// ── The plan for the upcoming session ─────────────────────────────────
// input: { routine, exerciseNames, list, readiness, weeklyTarget, today }
// returns { hasData, headline:{tone,title,text}, plan:[…], tips:[{tag,text}], expect }
function buildCoachPlan({ routine = '', exerciseNames = [], list = [], readiness = null, weeklyTarget = 0, today }) {
  const todayStr = today || getLocalDateString();
  const out = { hasData: list.length > 0, headline: null, plan: [], tips: [], expect: null };
  if (!list.length) return out;

  const layoff = daysBetween(list[0].date, todayStr);
  const { factor, why } = coachLoadFactor(layoff, readiness);

  // 1. Exercise-by-exercise plan
  const seen = new Set();
  exerciseNames.forEach(n => {
    const k = n.trim().toLowerCase();
    if (!k || seen.has(k)) return;
    seen.add(k);
    const s = suggestForExercise(n, list);
    if (!s) return;
    if (factor < 1 && s.kind !== 'deload') {
      s.weight = floorLoad(s.weight * factor);
      s.pr = false;
      s.eased = true;
    }
    out.plan.push(s);
  });

  // 2. Headline: how hard to go today
  if (factor < 1) {
    out.headline = {
      tone: 'caution',
      title: layoff >= 14 ? 'Easing back in' : 'Take it lighter today',
      text: `${why.join(' + ')}. Planned weights are about ${Math.round((1 - factor) * 100)}% lighter than your last numbers.`
    };
  } else if (readiness && readiness.hasSignal && readiness.level === 'moderate') {
    out.headline = { tone: 'neutral', title: 'Train, but listen to your body',
      text: readiness.reasons.length ? readiness.reasons.join(' · ') + '.' : 'A few small flags today.' };
  } else if (readiness && readiness.hasSignal && readiness.level === 'fresh') {
    out.headline = { tone: 'good', title: 'Green light',
      text: 'Recovery looks good. A solid day to push your top sets.' };
  } else {
    out.headline = { tone: 'neutral', title: routine ? `Plan for ${routine}` : "Today's plan",
      text: routine ? 'Weights below build on your last session.' : 'Pick a routine to get a weight plan.' };
  }

  // 3. Tips (most useful first)
  const prs = out.plan.filter(p => p.pr);
  if (prs.length) {
    const p = prs[0];
    out.tips.push({ tag: 'PR', text: `${p.name} at ${p.weight} kg × ${p.reps} would beat your best est. 1RM (${p.priorBest1RM} kg).` });
  }
  const stuck = out.plan.filter(p => p.kind === 'deload');
  if (stuck.length) {
    const p = stuck[0];
    out.tips.push({ tag: 'PLATEAU', text: `${p.name} has stalled at ${p.lastWeight} kg for ${p.sessions} sessions. Dropping to ${p.weight} kg gives you room to build back up.` });
  }

  if (weeklyTarget > 0) {
    const weekStart = getWeekStartStr(new Date(todayStr + 'T00:00:00'));
    const weekVol = list.filter(w => w.date >= weekStart).reduce((a, w) => a + workoutVolume(w), 0);
    const dow = (new Date(todayStr + 'T00:00:00').getDay() + 6) % 7; // Mon = 0
    const daysLeft = 7 - dow;
    const remaining = weeklyTarget - weekVol;
    const left = `${daysLeft} day${daysLeft === 1 ? '' : 's'} left`;
    out.tips.push({
      tag: 'WEEK',
      text: remaining <= 0
        ? `Weekly target already hit (${formatCompact(weekVol)} kg). Anything today is a bonus.`
        : weekVol === 0
          ? `Nothing logged this week yet. Your target is ${formatCompact(weeklyTarget)} kg, with ${left}.`
          : `${formatCompact(remaining)} kg to go for your ${formatCompact(weeklyTarget)} kg weekly target, with ${left}.`
    });
  }

  // After a week or more off every muscle is "overdue", so a gap tip would just be noise.
  const gaps = layoff < 7 ? coachMuscleGaps(list, todayStr) : [];
  if (gaps.length) {
    const g = gaps[0];
    const covered = out.plan.some(p => p.muscle === g.muscle);
    out.tips.push({ tag: 'GAP', text: `${g.muscle}: ${g.days} days since you last trained it${covered ? '. Today covers it.' : routine ? ' and it is not in this routine.' : '.'}` });
  }

  // 4. What to expect, from the last few times you ran this routine
  if (routine) {
    const same = list.filter(w => w.name.toLowerCase() === routine.toLowerCase()).slice(0, 3);
    if (same.length) {
      const vol = Math.round(same.reduce((a, w) => a + workoutVolume(w), 0) / same.length);
      const timed = same.filter(w => w.duration > 0);
      const mins = timed.length ? Math.round(timed.reduce((a, w) => a + w.duration, 0) / timed.length) : 0;
      out.expect = { volume: vol, minutes: mins };
      out.tips.push({ tag: 'TIME', text: `${routine} usually takes ${mins ? `~${mins} min and ` : ''}adds ~${formatCompact(vol)} kg.` });
    }
  }

  if (readiness && !readiness.hasSignal) {
    out.tips.push({ tag: 'TIP', text: 'Log sleep and soreness in the Daily check-in to sharpen tomorrow’s advice.' });
  }
  return out;
}

// ═══════════════ rendering (Log tab) ═══════════════

let coachTimer = null;
function scheduleCoach() {
  clearTimeout(coachTimer);
  coachTimer = setTimeout(renderCoach, 120);
}

function currentCoachExerciseNames() {
  let names = [...document.querySelectorAll('#exercisesList [data-field="name"]')]
    .map(i => i.value.trim()).filter(Boolean);
  if (!names.length) {
    const routine = (document.getElementById('wName').value || '').trim().toLowerCase();
    const src = routine && workouts.find(w => w.name.toLowerCase() === routine);
    if (src) names = [...new Set(src.exercises.map(e => e.name))];
  }
  return names;
}

function renderCoach() {
  const card = document.getElementById('coachCard');
  if (!card) return;
  // "Upcoming session" advice: hide it while a session is running, or with no history yet
  if (sessionStartTime || !workouts.length) { card.style.display = 'none'; return; }

  const routine = (document.getElementById('wName').value || '').trim();
  const plan = buildCoachPlan({
    routine,
    exerciseNames: currentCoachExerciseNames(),
    list: workouts,
    readiness: computeReadiness(),
    weeklyTarget
  });
  if (!plan.hasData || !plan.headline) { card.style.display = 'none'; return; }

  card.style.display = '';
  card.dataset.tone = plan.headline.tone;
  card.classList.toggle('collapsed', localStorage.getItem('ctrlset_coach_collapsed') === '1');
  document.getElementById('coachTitle').textContent = plan.headline.title;
  document.getElementById('coachText').textContent = plan.headline.text;

  const signed = n => (n > 0 ? '+' : '') + (Math.round(n * 100) / 100);
  const kindLabel = p => {
    if (p.eased) return `↓ ${signed(p.weight - p.lastWeight)}`;
    if (p.kind === 'up') return `↑ ${signed(p.weight - p.lastWeight)}`;
    if (p.kind === 'deload') return `↓ ${signed(p.weight - p.lastWeight)}`;
    return '= hold';
  };
  const kindClass = p => (p.eased || p.kind === 'deload') ? 'dn' : p.kind === 'up' ? 'up' : 'eq';

  document.getElementById('coachPlan').innerHTML = plan.plan.map(p => `
    <div class="coach-row">
      <div class="coach-ex"><b>${escapeHtml(p.name)}</b><small>${escapeHtml(p.eased ? 'Eased from ' + p.lastWeight + ' kg' : p.note)}</small></div>
      <div class="coach-val">${p.weight}<i> kg × ${p.reps}</i></div>
      <div class="coach-pills">${p.pr ? '<span class="coach-pr">PR</span>' : ''}<span class="d plain ${kindClass(p)}"><span>${kindLabel(p)}</span></span></div>
    </div>`).join('');
  document.getElementById('coachApply').style.display = plan.plan.length ? '' : 'none';

  document.getElementById('coachTips').innerHTML = plan.tips.slice(0, 4).map(t =>
    `<div class="coach-tip"><b>${t.tag}</b><span>${escapeHtml(t.text)}</span></div>`).join('');
}

function toggleCoach() {
  const card = document.getElementById('coachCard');
  const collapsed = card.classList.toggle('collapsed');
  localStorage.setItem('ctrlset_coach_collapsed', collapsed ? '1' : '0');
}

// Fill suggested weights into rows that are still empty. Never overwrites typed numbers.
function applyCoachPlan() {
  const plan = buildCoachPlan({
    routine: (document.getElementById('wName').value || '').trim(),
    exerciseNames: currentCoachExerciseNames(),
    list: workouts,
    readiness: computeReadiness(),
    weeklyTarget
  }).plan;

  let filled = 0;
  document.querySelectorAll('#exercisesList > .exercise-block').forEach(block => {
    const name = block.querySelector('[data-field="name"]').value.trim().toLowerCase();
    const item = plan.find(p => p.name.toLowerCase() === name);
    if (!item) return;
    block.querySelectorAll('.load-row').forEach(row => {
      const w = row.querySelector('[data-field="weight"]');
      if (w.value) return;
      w.value = item.weight;
      const reps = row.querySelector('[data-field="reps"]');
      if (!reps.value) reps.value = item.reps;
      const [, bid, lid] = row.id.split('-');
      updateDeltaLoad(bid, lid);
      filled++;
    });
  });
  toast(filled ? `Filled ${filled} weight${filled === 1 ? '' : 's'} from the plan` : 'Nothing to fill. Weights are already entered.', filled ? '🎯' : undefined);
}

// Keep the card in step with what's on screen
(function watchCoach() {
  const list = document.getElementById('exercisesList');
  if (list) {
    new MutationObserver(scheduleCoach).observe(list, { childList: true });
    list.addEventListener('focusout', e => { if (e.target.matches('[data-field="name"]')) scheduleCoach(); });
  }
})();
