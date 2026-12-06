// Duplikate zusammenführen: gleiche Startzeit ±2 min und Distanz ±3 % gelten als dieselbe Aktivität. Garmin gewinnt.
export function mergeActivities(existing, incoming) {
  const all = new Map(existing.map((a) => [a.id, a]));
  for (const a of incoming) {
    const old = all.get(a.id);
    all.set(a.id, old ? { ...old, ...a, laps: a.laps || old.laps, splits: a.splits || old.splits, rpe: old.rpe, feel: old.feel, pain: old.pain, workoutId: old.workoutId } : a);
  }
  const list = [...all.values()];
  const byDate = {};
  for (const a of list) (byDate[a.date] ||= []).push(a);
  for (const day of Object.values(byDate)) {
    for (const a of day) a.dupOf = a.dupOf && all.has(a.dupOf) ? a.dupOf : null;
    const g = day.filter((a) => a.source === 'garmin');
    const s = day.filter((a) => a.source === 'strava');
    for (const sa of s) {
      const match = g.find((ga) => Math.abs(new Date(ga.start) - new Date(sa.start)) <= 120000 && Math.abs(ga.km - sa.km) <= Math.max(0.05, ga.km * 0.03));
      if (match) {
        sa.dupOf = match.id;
        if (!match.laps && sa.laps) match.laps = sa.laps;
        if (!match.splits && sa.splits) match.splits = sa.splits;
      }
    }
  }
  return list;
}

export const primary = (acts) => acts.filter((a) => !a.dupOf);
