const test = require('node:test');
const assert = require('node:assert/strict');
const { createTestContext } = require('./harness');

test('getWeekStartStr is Monday-based', () => {
  const ctx = createTestContext();
  // Wed 16 Dec 2026 -> Mon 14 Dec
  assert.equal(ctx.getWeekStartStr(new Date(2026, 11, 16)), '2026-12-14');
  // Sunday belongs to the week that started the previous Monday
  assert.equal(ctx.getWeekStartStr(new Date(2026, 10, 22)), '2026-11-16');
  // Monday maps to itself
  assert.equal(ctx.getWeekStartStr(new Date(2026, 10, 16)), '2026-11-16');
});

test('formatCompact', () => {
  const ctx = createTestContext();
  assert.equal(ctx.formatCompact(1003456), '1.00M');
  assert.equal(ctx.formatCompact(20000), '20k');
  assert.equal(ctx.formatCompact(55390), '55.4k');
  assert.equal(ctx.formatCompact(500000), '500k');
  assert.equal(ctx.formatCompact(950), '950');
});

test('formatDateRange', () => {
  const ctx = createTestContext();
  assert.equal(ctx.formatDateRange('2026-11-16', '2026-11-22'), 'Nov 16 – 22');
  assert.equal(ctx.formatDateRange('2026-11-16', '2026-11-22', '–'), 'Nov 16–22');
  assert.equal(ctx.formatDateRange('2026-11-30', '2026-12-06'), 'Nov 30 – Dec 6');
});

test('recentRoutineNames + suggestNextRoutine rotate through recent routines', () => {
  const ctx = createTestContext();
  const mk = name => ({ name, exercises: [] });
  // newest first: Leg, Upper, Leg, Arm, Upper, (older) Arm & Leg
  const list = ['Leg Day', 'Upper Day', 'Leg Day', 'Arm Day', 'Upper Day', 'Arm & Leg'].map(mk);
  assert.deepEqual(Array.from(ctx.recentRoutineNames(list)), ['Leg Day', 'Upper Day', 'Arm Day', 'Arm & Leg']);
  // among the 5 most recent, the least recently done is Arm Day
  assert.equal(ctx.suggestNextRoutine(list), 'Arm Day');
  assert.equal(ctx.suggestNextRoutine([]), '');
  assert.equal(ctx.suggestNextRoutine([mk('Push')]), 'Push');
});

test('bestSetInWorkout picks the set with the highest estimated 1RM', () => {
  const ctx = createTestContext();
  const w = { exercises: [
    { name: 'Bench Press', sets: 3, reps: 10, weight: 60 },
    { name: 'Bench Press', sets: 1, reps: 3, weight: 80 },
    { name: 'Squat', sets: 3, reps: 5, weight: 100 }
  ] };
  assert.equal(ctx.bestSetInWorkout(w, 'bench press').weight, 80);
  assert.equal(ctx.bestSetInWorkout(w, 'Deadlift'), null);
});

test('workoutVolume sums sets x reps x weight', () => {
  const ctx = createTestContext();
  assert.equal(ctx.workoutVolume({ exercises: [{ sets: 3, reps: 10, weight: 60 }, { sets: 1, reps: 8, weight: 62.5 }] }), 2300);
});
