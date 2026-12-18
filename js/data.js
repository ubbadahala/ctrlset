function exportJSON() {
  if (!workouts.length && !recoveryLogs.length && !restDays.length) {
    return toast('No data to export!');
  }

  // Create a bundle of all user data including the latest features
  const backupData = {
    version: "4.1", // v4.1: restDays entries now include restType (active/complete)
    workouts: workouts,
    recovery: recoveryLogs,
    exercises: exercisesDB,
    restDays: restDays,
    weeklyTarget: weeklyTarget,
    lightMode: localStorage.getItem('ctrlset_light_mode') || '0'
  };

  const dataStr = "data:text/json;charset=utf-8," + encodeURIComponent(JSON.stringify(backupData));
  const dlAnchorElem = document.createElement('a');
  dlAnchorElem.setAttribute("href", dataStr);
  dlAnchorElem.setAttribute("download", `ctrlset_full_backup_${getLocalDateString()}.json`);
  dlAnchorElem.click();
  toast('Full backup exported! 💾');
}

async function importJSON() {
  const fileInput = document.getElementById('importFile');
  const file = fileInput.files[0];
  if (!file) return toast('Please select a JSON file first');
  if (!currentUser) return toast('You must be logged in to import data.');

  const reader = new FileReader();
  reader.onload = async function(e) {
    try {
      const imported = JSON.parse(e.target.result);
      
      const doImport = async () => {
        toast('Uploading to cloud... Please wait ⏳');
        
        // 1. IMPORT CUSTOM EXERCISES FIRST (So we get their IDs)
        // We will build a dictionary to map names to IDs: { "bench press": "uuid-1234", ... }
        const exerciseIdMap = {}; 
        
        // Populate the dictionary with existing exercises from the cloud
        exercisesDB.forEach(ex => {
            if (ex.id) exerciseIdMap[ex.name.toLowerCase()] = ex.id;
        });

        if (imported.exercises && imported.exercises.length > 0) {
          const exercisesToInsert = [];
          const queuedNames = new Set(); // tracks names already queued from THIS import, so duplicates within the file itself are also caught

          for (const ex of imported.exercises) {
            const key = (ex.name || '').toLowerCase();
            // Only queue if it's new — not already in the cloud, and not already queued earlier in this same file
            if (ex.name && key && !exerciseIdMap[key] && !queuedNames.has(key)) {
              exercisesToInsert.push({
                user_id: currentUser.id,
                name: ex.name,
                muscle_group: ex.muscle || ''
              });
              queuedNames.add(key);
            }
          }

          if (exercisesToInsert.length > 0) {
             // Insert the new exercises AND return the data so we get the new IDs
             const { data: newExData, error } = await supabaseClient
                .from('exercises')
                .insert(exercisesToInsert)
                .select();
                
             if (!error && newExData) {
                 // Add the brand new exercises to our dictionary
                 newExData.forEach(ex => {
                     exerciseIdMap[ex.name.toLowerCase()] = ex.id;
                 });
             }
          }
        }

        // 2. IMPORT WORKOUTS (Now we can link the exercise_id)
        if (imported.workouts && imported.workouts.length > 0) {
          for (const w of imported.workouts) {
            const { data: dbW, error: wErr } = await supabaseClient
              .from('workouts')
              .insert({
                user_id: currentUser.id,
                name: w.name,
                workout_date: w.date,
                duration_minutes: w.duration || 0,
                primary_muscle: w.muscle || '',
                notes: w.notes || ''
              })
              .select().single();

            if (!wErr && w.exercises && w.exercises.length > 0) {
              const setsToInsert = w.exercises.map((ex, idx) => ({
                workout_id: dbW.id,
                // Look up the ID from our dictionary! If it doesn't exist, it stays null.
                exercise_id: exerciseIdMap[(ex.name || '').toLowerCase()] || null, 
                exercise_name: ex.name,
                muscle_group: ex.muscle || '',
                sets: ex.sets,
                reps: ex.reps,
                weight_kg: ex.weight,
                set_order: idx
              }));
              await supabaseClient.from('workout_sets').insert(setsToInsert);
            }
          }
        }

        // 3. Import Recovery Logs
        if (imported.recovery && imported.recovery.length > 0) {
          const recoveryToInsert = imported.recovery.map(r => ({
            user_id: currentUser.id,
            log_date: r.date,
            sleep_hours: r.sleep || 0,
            protein_g: r.protein || 0,
            bodyweight_kg: r.bodyweight || 0,
            zinc: r.zinc || false,
            creatine: r.creatine || false,
            soreness: r.soreness || 5
          }));
          await supabaseClient.from('recovery_logs').upsert(recoveryToInsert, { onConflict: 'user_id, log_date' });
        }

        // 4. Import Rest Days
        if (imported.restDays && imported.restDays.length > 0) {
          const restsToInsert = imported.restDays.map(rd => ({
            user_id: currentUser.id,
            rest_date: typeof rd === 'string' ? rd : rd.date,
            rest_type: typeof rd === 'string' ? 'complete' : (rd.restType || 'complete')
          }));
          await supabaseClient.from('rest_days').upsert(restsToInsert, { onConflict: 'user_id, rest_date' });
        }

        // 5. Import Settings 
        if (imported.weeklyTarget !== undefined || imported.lightMode !== undefined) {
           await supabaseClient.from('user_settings').upsert({
              user_id: currentUser.id,
              weekly_target: imported.weeklyTarget || weeklyTarget,
              light_mode: imported.lightMode || (document.body.classList.contains('light-mode') ? '1' : '0')
           }, { onConflict: 'user_id' });
        }

        // Finalize
        await syncDataFromSupabase();
        toast('Data restored to cloud successfully! ✅');
        fileInput.value = '';
      };

      showConfirm({
        icon: '⬆️',
        title: 'Import Backup to Cloud',
        body: 'This will upload and merge your backup file into your cloud database. Continue?',
        confirmLabel: 'Import to Cloud',
        onConfirm: doImport
      });
    } catch (err) {
      console.error(err);
      toast('Error: Invalid backup file.');
    }
  };
  reader.readAsText(file);
}

function exportCSV() {
  if (!workouts.length && !recoveryLogs.length && !restDays.length) return toast('No data to export!');

  let csvContent = "data:text/csv;charset=utf-8,";

  // ── WORKOUTS SECTION ──
  if (workouts.length) {
    csvContent += "WORKOUTS\n";
    csvContent += "Date,Workout Name,Duration (min),Exercise,Muscle,Sets,Reps,Weight (kg),Est. 1RM (kg),Volume (kg),Notes\n";

    workouts.forEach(w => {
      const date = w.date;
      const wName = `"${w.name || ''}"`;
      const dur = w.duration || '';
      const notes = `"${(w.notes || '').replace(/"/g, '""')}"`;

      w.exercises.forEach(e => {
        const eName = `"${e.name || ''}"`;
        const eMuscle = e.muscle || '';
        const oneRM = Math.round(calculate1RM(e.weight, e.reps));
        const volume = Math.round(e.sets * e.reps * e.weight);
        const row = [date, wName, dur, eName, eMuscle, e.sets, e.reps, e.weight, oneRM, volume, notes].join(",");
        csvContent += row + "\n";
      });
    });
  }

  // ── RECOVERY LOG SECTION ──
  if (recoveryLogs.length) {
    csvContent += "\nRECOVERY LOG\n";
    csvContent += "Date,Sleep (hrs),Protein (g),Bodyweight (kg),Zinc,Creatine,Soreness (1-10)\n";

    [...recoveryLogs]
      .sort((a, b) => new Date(a.date) - new Date(b.date))
      .forEach(r => {
        const row = [
          r.date,
          r.sleep || 0,
          r.protein || 0,
          r.bodyweight || '',
          r.zinc ? 'Yes' : 'No',
          r.creatine ? 'Yes' : 'No',
          r.soreness || ''
        ].join(",");
        csvContent += row + "\n";
      });
  }

  // ── REST DAYS SECTION ──
  if (restDays.length) {
    csvContent += "\nREST DAYS\nDate,Type\n";
    [...restDays].sort((a, b) => a.date.localeCompare(b.date)).forEach(r => {
      csvContent += `${r.date},${r.restType === 'active' ? 'Active Rest' : 'Complete Rest'}\n`;
    });
  }

  const encodedUri = encodeURI(csvContent);
  const link = document.createElement("a");
  link.setAttribute("href", encodedUri);
  link.setAttribute("download", `ctrlset_export_${getLocalDateString()}.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  toast('Full CSV exported! 📊');
}

function clearAllData() {
  if (!currentUser) return toast("You must be logged in.");

  showConfirm({
    icon: '⚠️',
    title: 'Wipe Cloud Data',
    body: 'This permanently deletes ALL your workouts, recovery logs, and custom exercises from the cloud. Make sure you exported a backup first!',
    confirmLabel: 'Delete Everything',
    danger: true,
    onConfirm: async () => {
      toast('Wiping cloud data... ⏳');
      try {
        // Because of Foreign Keys, delete sets first, then workouts
        await supabaseClient.from('workout_sets').delete().neq('id', '00000000-0000-0000-0000-000000000000'); // Trick to delete all for this user via RLS
        await supabaseClient.from('workouts').delete().eq('user_id', currentUser.id);
        await supabaseClient.from('recovery_logs').delete().eq('user_id', currentUser.id);
        await supabaseClient.from('rest_days').delete().eq('user_id', currentUser.id);
        await supabaseClient.from('exercises').delete().eq('user_id', currentUser.id);
        
        // Resync to clear the screen
        await syncDataFromSupabase();
        toast('All cloud data wiped. 🗑️');
      } catch (err) {
        console.error(err);
        toast('Error wiping data.');
      }
    }
  });
}

function renderExerciseDB() {
  const datalist = document.getElementById('exercise-db');
  datalist.innerHTML = exercisesDB.map(ex => `<option value="${ex.name}">`).join('');
}

function renderSettingsExerciseList() {
  const list = document.getElementById('settingsExerciseList');
  const summary = document.getElementById('exDbSummary');
  if (summary) {
    const flagged = exercisesDB.filter(e => e.injuryNote).length;
    summary.textContent = `${exercisesDB.length} exercises · ${flagged ? flagged + ' flagged' : 'injury flags'}`;
  }
  if (!list) return;
  if (exercisesDB.length === 0) {
    list.innerHTML = `<div class="empty-inline">No exercises found.</div>`;
    return;
  }

  list.innerHTML = exercisesDB.map((ex, index) => `
    <div class="settings-exercise-row">
      <input type="text" value="${escapeAttr(ex.name)}" class="settings-exercise-name" aria-label="Exercise name"
        onchange="renameExercise(${index}, this.value)">
      <select class="settings-exercise-muscle" aria-label="Muscle group"
        onchange="setExerciseMuscle(${index}, this.value)">
        ${MUSCLE_OPTIONS.map(m => `<option value="${m}" ${ex.muscle === m ? 'selected' : ''}>${m || '— muscle —'}</option>`).join('')}
      </select>
      <div class="settings-exercise-actions">
        <button class="btn-icon ${ex.injuryNote ? 'flagged' : ''}" onclick="setExerciseInjuryNote(${index})" title="${ex.injuryNote ? escapeAttr(ex.injuryNote) : 'Flag an injury concern'}" aria-label="Flag an injury concern">⚑</button>
        <button class="btn-icon" onclick="removeCustomExercise(${index})" aria-label="Remove exercise">✕</button>
      </div>
    </div>
  `).join('');
}

async function saveWeeklyTarget() {
  const val = parseInt(document.getElementById('weeklyTargetInput').value) || 0;
  weeklyTarget = val;
  
  if (currentUser) {
    toast('Saving target... 🎯');
    try {
      await supabaseClient.from('user_settings').upsert({
        user_id: currentUser.id,
        weekly_target: val
      }, { onConflict: 'user_id' });
    } catch (err) {
      console.error("Failed to save target:", err);
    }
  } else {
    localStorage.setItem('ctrlset_weekly_target', val);
  }

  updateWeeklyTargetBar();
  toast(val > 0 ? `Target set: ${val.toLocaleString()} kg/week 🎯` : 'Target cleared');
}

function toggleTrainingDay(pillEl) {
  pillEl.classList.toggle('active');
}

async function onRemindersToggle(checked) {
  if (!checked) return; // turning off doesn't need permission, just gets saved on next Save click

  if (!('Notification' in window)) {
    toast('Notifications aren\'t supported in this browser.');
    document.getElementById('remindersToggle').checked = false;
    return;
  }

  if (Notification.permission === 'granted') return;

  const permission = await Notification.requestPermission();
  if (permission !== 'granted') {
    toast('Notification permission denied — reminders won\'t show.');
    document.getElementById('remindersToggle').checked = false;
  }
}

async function saveReminderSettings() {
  const enabled = document.getElementById('remindersToggle').checked;
  const selectedDays = [...document.querySelectorAll('#trainingDayPicker .day-pill.active')]
    .map(pill => pill.dataset.day);

  if (enabled && (!('Notification' in window) || Notification.permission !== 'granted')) {
    toast('Enable notifications above first, then save.');
    return;
  }

  if (enabled) {
    const subscribed = await subscribeToPush();
    if (!subscribed) return; // subscribeToPush() already toasts the failure reason
  } else {
    await unsubscribeFromPush();
  }

  remindersEnabled = enabled;
  trainingDays = selectedDays.map(Number);

  const hint = document.getElementById('remindersHint');
  if (!currentUser) {
    if (hint) hint.textContent = 'Log in to sync reminder settings.';
    return;
  }

  try {
    await supabaseClient.from('user_settings').upsert({
      user_id: currentUser.id,
      reminders_enabled: enabled ? '1' : '0',
      training_days: selectedDays.join(',')
    }, { onConflict: 'user_id' });
    toast('Reminder settings saved ✓');
    if (hint) hint.textContent = enabled
      ? `Reminders on for ${selectedDays.length} day${selectedDays.length === 1 ? '' : 's'} a week.`
      : 'Reminders off.';
  } catch (err) {
    console.error('Failed to save reminder settings:', err);
    toast('Failed to save reminder settings.');
  }
}

// Checks whether today is a usual training day, a workout hasn't been
// logged yet today, and a reminder hasn't already fired today — then shows
// a browser notification. This only works while the app is open/recently
// visited in a tab; without a push server, browsers can't reliably wake a
// closed app or background it on a schedule.
function checkWorkoutReminder() {
  if (!remindersEnabled || !trainingDays.length) return;
  if (!('Notification' in window) || Notification.permission !== 'granted') return;

  const todayStr = getLocalDateString();
  const todayDow = new Date().getDay();
  if (!trainingDays.includes(todayDow)) return;

  const alreadyLoggedToday = workouts.some(w => w.date === todayStr);
  if (alreadyLoggedToday) return;

  const dismissedFor = localStorage.getItem('ctrlset_workout_reminder_shown');
  if (dismissedFor === todayStr) return;

  const body = "It's one of your usual training days — log today's workout on CtrlSet.";
  if (navigator.serviceWorker && navigator.serviceWorker.ready) {
    navigator.serviceWorker.ready.then(reg => {
      reg.showNotification('Time to train 💪', { body, icon: '/appicon/icon-192.png', tag: 'ctrlset-workout-reminder' });
    }).catch(() => new Notification('Time to train 💪', { body, icon: '/appicon/icon-192.png' }));
  } else {
    new Notification('Time to train 💪', { body, icon: '/appicon/icon-192.png' });
  }

  localStorage.setItem('ctrlset_workout_reminder_shown', todayStr);
}

function updateWeeklyTargetBar() {
  const volEl = document.getElementById('heroVol');
  if (!volEl) return;

  // Monday-based weeks (matches the History week headers)
  const thisStart = getWeekStartDate();
  const lastStart = new Date(thisStart); lastStart.setDate(thisStart.getDate() - 7);
  const thisStr = getLocalDateString(thisStart);
  const lastStr = getLocalDateString(lastStart);

  // Date strings compare alphabetically, so no timezone maths is needed.
  const sumVol = list => list.reduce((s, w) => s + workoutVolume(w), 0);
  const weekVol = sumVol(workouts.filter(w => w.date >= thisStr));
  const lastWeekVol = sumVol(workouts.filter(w => w.date >= lastStr && w.date < thisStr));

  volEl.textContent = Math.round(weekVol).toLocaleString();
  document.getElementById('heroLast').textContent = `Last week: ${Math.round(lastWeekVol).toLocaleString()} kg`;

  const targetEl = document.getElementById('heroTarget');
  const barWrap = document.getElementById('weeklyBarWrap');
  const hint = document.getElementById('weeklyTargetHint');
  if (weeklyTarget > 0) {
    targetEl.textContent = `/ ${formatCompact(weeklyTarget)} kg`;
    barWrap.style.display = '';
    document.getElementById('weeklyBarFill').style.width = Math.min(100, (weekVol / weeklyTarget) * 100) + '%';
    if (hint) hint.textContent = `Last week: ${Math.round((lastWeekVol / weeklyTarget) * 100)}% of target`;
  } else {
    targetEl.textContent = 'kg';
    barWrap.style.display = 'none';
    if (hint) hint.textContent = 'No target set';
  }
}

async function saveRecovery() {
  const date = document.getElementById('rDate').value;
  if (!date) return toast('Please select a date!');
  if (!currentUser) return toast('Not logged in!');

  const entry = {
    user_id: currentUser.id,
    log_date: date,
    sleep_hours: parseFloat(document.getElementById('rSleep').value) || null,
    protein_g: parseFloat(document.getElementById('rProtein').value) || null,
    bodyweight_kg: parseFloat(document.getElementById('rBodyweight').value) || null,
    zinc: document.getElementById('rZinc').checked,
    creatine: document.getElementById('rCreatine').checked,
    soreness: parseInt(document.getElementById('rSoreness').value) || 5
  };

  try {
    // Check if date exists to get the ID for updating
    const existing = recoveryLogs.find(r => r.date === date);
    
    if (existing && existing.id) {
      entry.id = existing.id; // Include ID to force an update on upsert
    }

    const { data, error } = await supabaseClient
      .from('recovery_logs')
      .upsert(entry, { onConflict: 'user_id, log_date' }) // Assumes a unique constraint on user_id + log_date
      .select()
      .single();

    if (error) throw error;

    // Update local UI
    if (existing) {
      Object.assign(existing, {
        sleep: entry.sleep_hours || 0,
        protein: entry.protein_g || 0,
        bodyweight: entry.bodyweight_kg || 0,
        zinc: entry.zinc,
        creatine: entry.creatine,
        soreness: entry.soreness
      });
    } else {
      recoveryLogs.unshift({
        id: data.id,
        date: data.log_date,
        sleep: entry.sleep_hours || 0,
        protein: entry.protein_g || 0,
        bodyweight: entry.bodyweight_kg || 0,
        zinc: entry.zinc,
        creatine: entry.creatine,
        soreness: entry.soreness
      });
    }

    toast('Recovery metrics saved! 🔋');
    if (navigator.vibrate) navigator.vibrate(100);
    checkRecoveryReminder();
    renderReadinessCard();
  } catch (err) {
    console.error(err);
    toast('Error saving recovery log.');
  }
}
