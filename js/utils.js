function getLocalDateString(dateObj = new Date()) {
  const tzOffset = dateObj.getTimezoneOffset() * 60000;
  return new Date(dateObj.getTime() - tzOffset).toISOString().split('T')[0];
}

function escapeHtml(str) {
  const div = document.createElement('div');
  div.textContent = str == null ? '' : str;
  return div.innerHTML;
}

function formatDate(dateStr) {
  const d = new Date(dateStr + 'T00:00:00');
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

function calculate1RM(weight, reps) {
  if (reps <= 1) return weight;
  // Epley Formula
  return weight * (1 + (reps / 30));
}

// bestSets: array of {weight, reps} — one entry per session, newest-first —
// representing the best set logged for a given exercise in that session.
function isStagnant(bestSets) {
  return bestSets.length >= 3 &&
    bestSets[0].weight === bestSets[1].weight &&
    bestSets[1].weight === bestSets[2].weight &&
    bestSets[0].reps <= bestSets[1].reps;
}

// ── Added for the v5 redesign ─────────────────────────────────────────

// Monday-based week start (matches the History week headers). Returns a
// local-midnight Date for the Monday on/before `d`.
function getWeekStartDate(d = new Date()) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

function getWeekStartStr(d = new Date()) {
  return getLocalDateString(getWeekStartDate(d));
}

// 1,000,000+ -> "1.00M", 10,000+ -> "20k" / "55.4k", otherwise "8,500".
function formatCompact(n) {
  n = Math.round(Number(n) || 0);
  if (n >= 1000000) return (n / 1000000).toFixed(2) + 'M';
  if (n >= 10000) return (Math.round(n / 100) / 10) + 'k';
  return n.toLocaleString();
}

// 'YYYY-MM-DD' -> 'Nov 16'
function formatShortDate(dateStr) {
  return new Date(dateStr + 'T00:00:00').toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

function escapeAttr(str) {
  return escapeHtml(str).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function workoutVolume(w) {
  return w.exercises.reduce((a, e) => a + e.sets * e.reps * e.weight, 0);
}

// Best set (highest estimated 1RM) a workout logged for one exercise name.
function bestSetInWorkout(w, name) {
  const key = String(name || '').toLowerCase();
  const sets = w.exercises.filter(e => e.name.toLowerCase() === key);
  if (!sets.length) return null;
  return sets.reduce((a, b) => calculate1RM(a.weight, a.reps) >= calculate1RM(b.weight, b.reps) ? a : b);
}

// Distinct workout names, most recently used first.
function recentRoutineNames(list, limit = 12) {
  const seen = new Set();
  const names = [];
  list.slice(0, limit).forEach(w => {
    const k = (w.name || '').toLowerCase();
    if (k && !seen.has(k)) { seen.add(k); names.push(w.name); }
  });
  return names;
}

// "Up next" rotation: among the routines used in the 5 most recent workouts,
// the one done least recently. `list` must be newest-first.
function suggestNextRoutine(list) {
  const recent = list.slice(0, 5);
  const names = recentRoutineNames(recent, 5);
  return names.length ? names[names.length - 1] : '';
}

// 'YYYY-MM-DD' pair -> 'Nov 16 – 22' (same month) or 'Nov 30 – Dec 6'.
function formatDateRange(aStr, bStr, sep = ' – ') {
  const a = new Date(aStr + 'T00:00:00'), b = new Date(bStr + 'T00:00:00');
  const m = d => d.toLocaleDateString('en-US', { month: 'short' });
  return a.getMonth() === b.getMonth()
    ? `${m(a)} ${a.getDate()}${sep}${b.getDate()}`
    : `${m(a)} ${a.getDate()}${sep}${m(b)} ${b.getDate()}`;
}

// How many of your most recent sessions used the same top weight for a lift
// (consecutive, newest first). `bestSets` is one best set per session, newest first.
// This is the real length of a plateau; isStagnant() only needs 3 to trigger.
function plateauSessions(bestSets) {
  if (!bestSets.length) return 0;
  let n = 1;
  while (n < bestSets.length && bestSets[n].weight === bestSets[0].weight) n++;
  return n;
}
