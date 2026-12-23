const test = require('node:test');
const assert = require('node:assert/strict');
const { createTestContext } = require('./harness');

const E = (name, muscle, sets, reps, weight) => ({ name, muscle, sets, reps, weight });
const W = (date, name, exercises, duration = 60) => ({ date, name, duration, exercises });
const TODAY = '2026-12-16'; // a Wednesday

test('suggestForExercise: adds 2.5 kg once 8+ reps are hit (upper body)', () => {
  const ctx = createTestContext();
  const s = ctx.suggestForExercise('Bench Press', [W('2026-12-14', 'Upper', [E('Bench Press', 'Chest', 3, 10, 60)])]);
  assert.equal(s.kind, 'up'); assert.equal(s.weight, 62.5); assert.equal(s.reps, 8);
  assert.equal(s.pr, false); // 62.5 x 8 (79) does not beat 60 x 10 (80)
});

test('suggestForExercise: legs jump 5 kg and can flag a PR', () => {
  const ctx = createTestContext();
  const s = ctx.suggestForExercise('Squat', [W('2026-12-14', 'Legs', [E('Squat', 'Legs', 3, 8, 100)])]);
  assert.equal(s.weight, 105); assert.equal(s.pr, true);
  assert.equal(ctx.suggestForExercise('Leg Press', [W('2026-12-14', 'x', [E('Leg Press', '', 3, 10, 100)])]).weight, 105); // by name
});

test('suggestForExercise: holds the weight and asks for one more rep when reps are low', () => {
  const ctx = createTestContext();
  const s = ctx.suggestForExercise('Row', [W('2026-12-14', 'x', [E('Row', 'Back', 3, 6, 40)])]);
  assert.equal(s.kind, 'hold'); assert.equal(s.weight, 40); assert.equal(s.reps, 7);
});

test('suggestForExercise: deloads 10% after three identical sessions', () => {
  const ctx = createTestContext();
  const list = ['2026-12-14', '2026-12-10', '2026-12-06'].map(d => W(d, 'x', [E('OHP', 'Shoulders', 3, 8, 50)]));
  const s = ctx.suggestForExercise('OHP', list);
  assert.equal(s.kind, 'deload'); assert.equal(s.weight, 45); assert.equal(s.pr, false);
});

test('suggestForExercise: unknown or empty names return null', () => {
  const ctx = createTestContext();
  assert.equal(ctx.suggestForExercise('Nope', [W('2026-12-14', 'x', [E('Squat', 'Legs', 3, 8, 100)])]), null);
  assert.equal(ctx.suggestForExercise('', []), null);
});

test('buildCoachPlan: no history means no plan', () => {
  const ctx = createTestContext();
  assert.equal(ctx.buildCoachPlan({ list: [], today: TODAY }).hasData, false);
});

test('buildCoachPlan: 14+ days off eases the weights; 28+ eases more', () => {
  const ctx = createTestContext();
  const mk = d => [W(d, 'Upper', [E('Bench Press', 'Chest', 3, 10, 60)])];
  const a = ctx.buildCoachPlan({ routine: 'Upper', exerciseNames: ['Bench Press'], list: mk('2026-11-22'), today: TODAY });
  assert.equal(a.headline.tone, 'caution'); assert.equal(a.headline.title, 'Easing back in');
  assert.equal(a.plan[0].weight, 55);      // floor(62.5 * 0.9 = 56.25 to a 2.5 step)
  assert.equal(a.plan[0].eased, true);
  const b = ctx.buildCoachPlan({ routine: 'Upper', exerciseNames: ['Bench Press'], list: mk('2026-10-01'), today: TODAY });
  assert.equal(b.plan[0].weight, 52.5);    // x0.85
  const fresh = ctx.buildCoachPlan({ routine: 'Upper', exerciseNames: ['Bench Press'], list: mk('2026-12-14'), today: TODAY });
  assert.equal(fresh.plan[0].weight, 62.5); assert.notEqual(fresh.headline.tone, 'caution');
});

test('buildCoachPlan: readiness drives the headline', () => {
  const ctx = createTestContext();
  const list = [W('2026-12-14', 'Upper', [E('Bench Press', 'Chest', 3, 10, 60)])];
  const tired = ctx.buildCoachPlan({ exerciseNames: ['Bench Press'], list, today: TODAY, readiness: { level: 'fatigued', hasSignal: true, reasons: ['Only 5h sleep logged'] } });
  assert.equal(tired.headline.title, 'Take it lighter today'); assert.equal(tired.plan[0].weight, 55);
  const good = ctx.buildCoachPlan({ exerciseNames: ['Bench Press'], list, today: TODAY, readiness: { level: 'fresh', hasSignal: true, reasons: [] } });
  assert.equal(good.headline.tone, 'good'); assert.equal(good.plan[0].weight, 62.5);
  const none = ctx.buildCoachPlan({ exerciseNames: ['Bench Press'], list, today: TODAY, readiness: { level: 'fresh', hasSignal: false, reasons: [] } });
  assert.ok(none.tips.some(t => t.tag === 'TIP'));
});

test('buildCoachPlan: weekly target, muscle gap and routine expectations', () => {
  const ctx = createTestContext();
  const list = [
    W('2026-12-14', 'Leg Day', [E('Squat', 'Legs', 4, 10, 100)], 100),   // Mon: 4000 kg this week
    W('2026-12-07', 'Leg Day', [E('Squat', 'Legs', 4, 10, 100)], 80),
    W('2026-12-06', 'Upper', [E('Bench Press', 'Chest', 3, 10, 60)], 60), // Sun
    W('2026-12-04', 'Back Day', [E('Row', 'Back', 3, 10, 50)], 60)        // Back: 12 days ago
  ];
  const p = ctx.buildCoachPlan({ routine: 'Leg Day', exerciseNames: ['Squat'], list, weeklyTarget: 20000, today: TODAY });
  const week = p.tips.find(t => t.tag === 'WEEK');
  assert.ok(week.text.includes('16k kg to go') && week.text.includes('20k kg'), week.text);
  assert.ok(week.text.includes('5 days left'), week.text); // Wed..Sun
  const gap = p.tips.find(t => t.tag === 'GAP');
  assert.ok(gap.text.startsWith('Back: 12 days'), gap.text);
  assert.ok(gap.text.includes('not in this routine'), gap.text);
  assert.deepEqual({ ...p.expect }, { volume: 4000, minutes: 90 });
  const hit = ctx.buildCoachPlan({ routine: 'Leg Day', exerciseNames: ['Squat'], list, weeklyTarget: 3000, today: TODAY });
  assert.ok(hit.tips.find(t => t.tag === 'WEEK').text.includes('already hit'));
});

test('buildCoachPlan: PR watch and plateau tips appear', () => {
  const ctx = createTestContext();
  const list = ['2026-12-14', '2026-12-10', '2026-12-06'].map(d => W(d, 'x', [E('OHP', 'Shoulders', 3, 8, 50), E('Squat', 'Legs', 3, 8, 100)]));
  list[0].exercises[1].weight = 100;
  const p = ctx.buildCoachPlan({ exerciseNames: ['OHP', 'Squat'], list, today: TODAY });
  assert.ok(p.tips.some(t => t.tag === 'PLATEAU' && t.text.startsWith('OHP')));
  assert.ok(p.plan.find(x => x.name === 'OHP').kind === 'deload');
});

test('buildCoachPlan: weekly tip wording when nothing is logged yet; no gap tip after time off', () => {
  const ctx = createTestContext();
  const old = [W('2026-11-20', 'Upper', [E('Bench Press', 'Chest', 3, 10, 60)]), W('2026-11-10', 'Back Day', [E('Row', 'Back', 3, 10, 50)])];
  const p = ctx.buildCoachPlan({ routine: 'Upper', exerciseNames: ['Bench Press'], list: old, weeklyTarget: 20000, today: TODAY });
  const week = p.tips.find(t => t.tag === 'WEEK');
  assert.ok(week.text.startsWith('Nothing logged this week yet'), week.text);
  assert.ok(!week.text.includes('to go'));
  assert.equal(p.tips.find(t => t.tag === 'GAP'), undefined); // 26 days off: everything is overdue
});

test('plateau length is the real number of sessions at the same weight', () => {
  const ctx = createTestContext();
  const mk = (date, w, r) => W(date, 'x', [E('OHP', 'Shoulders', 3, r, w)]);
  // newest first: five sessions at 50 kg, then an older one at 47.5
  const list = [mk('2026-12-14', 50, 8), mk('2026-12-11', 50, 8), mk('2026-12-08', 50, 8), mk('2026-12-05', 50, 8), mk('2026-12-02', 50, 8), mk('2026-11-29', 47.5, 8)];
  const s = ctx.suggestForExercise('OHP', list);
  assert.equal(s.kind, 'deload'); assert.equal(s.sessions, 5);
  assert.ok(s.note.includes('for 5 sessions'), s.note);
  const plan = ctx.buildCoachPlan({ exerciseNames: ['OHP'], list, today: TODAY });
  assert.ok(plan.tips.find(t => t.tag === 'PLATEAU').text.includes('for 5 sessions'));
  // exactly three still reads three
  assert.equal(ctx.suggestForExercise('OHP', list.slice(2, 5)).sessions, 3);
  // helper edge cases
  assert.equal(ctx.plateauSessions([]), 0);
  assert.equal(ctx.plateauSessions([{ weight: 50 }, { weight: 45 }]), 1);
});
