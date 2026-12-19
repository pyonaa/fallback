// Backend for the readiness report (task #37): how one drill went, compared with the last drill
// of the same system or systems. Also the list of past drills.
// The rules are in docs/ARCHITECTURE.md, section 3, "Readiness report".
// These actions are added to the command board's resolver, so manifest.yml needs no change.

import {
  getAcknowledgement,
  getActivation,
  getDepartment,
  getRecoveryTask,
  getSettings,
  listAcknowledgements,
  listActivations,
} from '../storage';
import demoHospital from '../demo/demo-hospital.json';
import {
  ACKNOWLEDGED_HOW,
  countText,
  formatClockTime,
  formatDateTime,
  formatDayMonth,
  formatShortDate,
  joinNames,
  loadSystems,
  resolver,
} from './index';
import { roleIn } from './portal';

const MINUTE = 60 * 1000; // in milliseconds

// Only a drill that has ended has a report
const hasEnded = (activation) =>
  activation?.type === 'drill' && ['recovering', 'closed'].includes(activation.status);

// "6 min", "1 h 10 min" or "1 day 2 h"
const formatMinutes = (minutes) => {
  const days = Math.floor(minutes / (24 * 60));
  const hours = Math.floor(minutes / 60) % 24;
  const parts = [days && countText(days, 'day'), hours && `${hours} h`, minutes % 60 && `${minutes % 60} min`];
  return parts.filter(Boolean).join(' ') || '0 min';
};

// "Sat 12 Dec 2026" on the hospital's clock
const formatFullDate = (isoTime, timeZone) =>
  `${formatShortDate(isoTime, timeZone)} ${new Date(isoTime).toLocaleDateString('en-GB', { year: 'numeric', timeZone })}`;

// The middle value of a list of numbers, or null if the list is empty.
// With an even count there are two middle values, so it is halfway between them.
const median = (numbers) => {
  if (numbers.length === 0) return null;
  const sorted = [...numbers].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

// Works out a drill's numbers from its saved times. Used for this drill and for the last one.
// Minutes are rounded up, so someone 30 seconds late is never "0 min late".
const loadResults = async (drill, deadlineSetting) => {
  const deadlineMinutes = drill.ackDeadlineMinutes ?? deadlineSetting; // older drills didn't save their own
  const startedAt = Date.parse(drill.startedAt);
  const deadlineAt = startedAt + deadlineMinutes * MINUTE;

  // The list says which departments there are. Each record is then read directly,
  // because a list can be a moment out of date and the report opens right after End drill.
  const departmentIds = (await listAcknowledgements(drill.id)).map((item) => item.departmentId);
  const [acknowledgements, tasks] = await Promise.all([
    Promise.all(departmentIds.map((departmentId) => getAcknowledgement(drill.id, departmentId))),
    Promise.all(departmentIds.map((departmentId) => getRecoveryTask(drill.id, departmentId))),
  ]);

  const responseTimes = acknowledgements
    .filter((item) => item.acknowledgedAt)
    .map((item) => Date.parse(item.acknowledgedAt) - startedAt);
  const onTimeCount = responseTimes.filter((time) => time < deadlineAt - startedAt).length;
  const medianTime = median(responseTimes);

  // Recovery time runs from the drill's end to the last back-entry task that was finished
  const doneTimes = tasks.filter((task) => task?.doneAt).map((task) => Date.parse(task.doneAt));
  const allDone = doneTimes.length === tasks.length;

  return {
    deadlineMinutes,
    deadlineAt,
    acknowledgements,
    total: acknowledgements.length,
    acknowledgedCount: responseTimes.length,
    onTimeCount,
    overdueCount: acknowledgements.length - onTimeCount, // late, or never acknowledged
    coverage: `${Math.round((onTimeCount / acknowledgements.length) * 100)}%`,
    // null when nobody acknowledged
    medianMinutes: medianTime === null ? null : Math.ceil(medianTime / MINUTE),
    doneCount: doneTimes.length,
    // null while any back-entry task isn't done
    recoveryMinutes: allDone ? Math.ceil((Math.max(...doneTimes) - Date.parse(drill.endedAt)) / MINUTE) : null,
  };
};

// The most recent earlier drill that has ended and had exactly the same systems, in any order
const findLastDrill = (drill, activations) => {
  const systemsOf = (item) => [...item.systemIds].sort().join(',');
  return activations
    .filter(
      (item) => hasEnded(item) && item.startedAt < drill.startedAt && systemsOf(item) === systemsOf(drill)
    )
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
};

// One department's result: how long it took, if it was late, and who acknowledged and how.
// responseMinutes is null if it never acknowledged.
const loadDepartment = async (acknowledgement, drill, deadlineAt) => {
  const { departmentId, acknowledgedAt, acknowledgedBy, acknowledgedHow, recordedByAccountId } = acknowledgement;
  // A department deleted from setup since the drill shows its ID as its name, with no coordinator or backup
  const department = (await getDepartment(departmentId)) ?? { id: departmentId, name: departmentId };
  const acknowledgedTime = acknowledgedAt ? Date.parse(acknowledgedAt) : null;
  const isLate = acknowledgedTime !== null && acknowledgedTime >= deadlineAt;
  return {
    id: department.id,
    name: department.name,
    coordinator: department.coordinator ?? null, // null only if it was deleted from setup
    backup: department.backup ?? null,
    escalatedAt: acknowledgement.escalatedAt ?? null,
    acknowledgedAt: acknowledgedAt ?? null,
    acknowledgedBy,
    how: ACKNOWLEDGED_HOW[acknowledgedHow],
    // On the board, the account is the person who pressed the button, not the one who acknowledged
    byBackup: acknowledgedHow !== 'board' && roleIn(department, recordedByAccountId)?.role === 'backup',
    responseMinutes:
      acknowledgedTime === null ? null : Math.ceil((acknowledgedTime - Date.parse(drill.startedAt)) / MINUTE),
    // At least 1, because exactly at the deadline already counts as late
    minutesLate: isLate ? Math.max(1, Math.ceil((acknowledgedTime - deadlineAt) / MINUTE)) : 0,
  };
};

// The small line under a department's bar: who acknowledged and how,
// or for one that never did, its coordinator and what happened with the backup
const describeWho = (department, deadlinePassed) => {
  const { acknowledgedAt, acknowledgedBy, how, byBackup, coordinator, backup, escalatedAt } = department;
  if (acknowledgedAt) return `${acknowledgedBy}${byBackup ? ' (backup)' : ''} · ${how}`;
  if (!coordinator) return 'No longer in setup';
  if (backup && escalatedAt) return `${coordinator.name} · backup ${backup.name} was asked`;
  if (!backup && deadlinePassed) return `${coordinator.name} · no backup to ask`;
  return coordinator.name;
};

// "Deadline passed: Ward 3B and ICU overdue. Ward 3B's backup, Miguel Soriano, was asked at 10:55. ICU has no backup."
const deadlineEventText = (overdue, timeZone) => {
  const asked = overdue
    .filter((department) => department.backup && department.escalatedAt)
    .map(
      ({ name, backup, escalatedAt }) =>
        `${name}'s backup, ${backup.name}, was asked at ${formatClockTime(escalatedAt, timeZone)}.`
    );
  // Leaves out departments deleted from setup (no coordinator), because we can't know if they had a backup
  const noBackup = overdue
    .filter((department) => department.coordinator && !department.backup)
    .map((department) => department.name);
  return [
    `Deadline passed: ${joinNames(overdue.map((department) => department.name))} overdue.`,
    ...asked,
    noBackup.length > 0 && `${joinNames(noBackup)} ${noBackup.length === 1 ? 'has' : 'have'} no backup.`,
  ]
    .filter(Boolean)
    .join(' ');
};

// The timeline, oldest first. overdue: true gives the row a red dot, like the board's activity log.
const buildTimeline = ({ drill, systemNames, departments, overdue, deadlineAt, deadlinePassed, timeZone }) => {
  const total = countText(departments.length, 'department');
  const events = [{ at: drill.startedAt, text: `Drill started: ${systemNames}. ${total} activated.` }];

  // Only if the deadline passed while the drill was running
  if (deadlinePassed && overdue.length > 0) {
    events.push({
      at: new Date(deadlineAt).toISOString(),
      text: deadlineEventText(overdue, timeZone),
      overdue: true,
    });
  }

  departments
    .filter((department) => department.acknowledgedAt)
    .forEach(({ name, acknowledgedAt, acknowledgedBy, how, minutesLate }) => {
      const late = minutesLate > 0 ? `, ${formatMinutes(minutesLate)} late` : '';
      events.push({ at: acknowledgedAt, text: `${name} acknowledged${late}. ${acknowledgedBy}, ${how}.` });
    });

  const never = departments.filter((department) => !department.acknowledgedAt).map((department) => department.name);
  const neverText = never.length > 0 ? ` ${joinNames(never)} never acknowledged.` : '';
  events.push({ at: drill.endedAt, text: `Drill ended.${neverText} Practice recovery started for ${total}.` });

  // Saved times are ISO text, which sorts correctly as text. Events at the same moment keep the order above.
  return events
    .sort((a, b) => a.at.localeCompare(b.at))
    .map((event) => ({ ...event, time: formatClockTime(event.at, timeZone) }));
};

// Everything the report screen shows, ready to display. payload: { activationId }
// Anyone who can open the command board may see it. No account IDs are sent.
// Returns { report }, or { error } when there is no report for that ID.
resolver.define('getReadinessReport', async ({ payload }) => {
  const activationId = payload?.activationId;
  const drill = typeof activationId === 'string' && activationId ? await getActivation(activationId) : null;
  if (drill?.type !== 'drill') return { error: 'This drill no longer exists. Reload the page.' };
  if (!hasEnded(drill)) return { error: "This drill hasn't ended yet, so it has no report." };

  // Same defaults as the Settings tab when nothing is saved yet
  const { ackDeadlineMinutes, timeZone } = (await getSettings()) ?? demoHospital.settings;
  const lastDrill = findLastDrill(drill, await listActivations());
  const [systems, results, last] = await Promise.all([
    loadSystems(drill),
    loadResults(drill, ackDeadlineMinutes),
    lastDrill ? loadResults(lastDrill, ackDeadlineMinutes) : null,
  ]);
  const systemNames = joinNames(systems.map((system) => system.name));
  const { deadlineAt, deadlineMinutes, total, acknowledgedCount, doneCount } = results;
  const deadlinePassed = Date.parse(drill.endedAt) >= deadlineAt;

  // Fastest first, then those that never acknowledged, by name
  const departments = (
    await Promise.all(results.acknowledgements.map((item) => loadDepartment(item, drill, deadlineAt)))
  ).sort((a, b) => {
    if (a.acknowledgedAt && b.acknowledgedAt) return a.acknowledgedAt.localeCompare(b.acknowledgedAt);
    if (a.acknowledgedAt || b.acknowledgedAt) return a.acknowledgedAt ? -1 : 1;
    return a.name.localeCompare(b.name);
  });
  const overdue = departments.filter((department) => !department.acknowledgedAt || department.minutesLate > 0);

  // The bars' scale fits the slowest department and the deadline, rounded up to the next 5 minutes
  const slowest = Math.max(deadlineMinutes, ...departments.map((department) => department.responseMinutes ?? 0));
  const scaleMinutes = Math.ceil(slowest / 5) * 5;

  // "Sat 12 Dec 2026, 10:42 to 11:05". The end's date is added only if it's another day.
  const startDay = formatFullDate(drill.startedAt, timeZone);
  const endDay = formatFullDate(drill.endedAt, timeZone);
  const endedTime = formatClockTime(drill.endedAt, timeZone);
  const whenText =
    `${startDay}, ${formatClockTime(drill.startedAt, timeZone)} to ` +
    (endDay === startDay ? endedTime : `${endDay}, ${endedTime}`);

  let compareText = `This is the first ${systemNames} drill, so there is nothing to compare with yet.`;
  if (lastDrill) {
    // Two drills on the same day also show the time, to tell them apart
    const sameDay = formatFullDate(lastDrill.startedAt, timeZone) === startDay;
    const lastDate = (sameDay ? formatDateTime : formatDayMonth)(lastDrill.startedAt, timeZone);
    compareText = `vs last ${systemNames} drill, ${lastDate}`;
  }

  // In each tile, "compare" is null when there is no last drill or it doesn't have that number
  return {
    report: {
      id: drill.id,
      summary: `${systemNames} drill · ${whenText} · ${countText(total, 'department')}`,
      compareText,
      overdue: {
        count: results.overdueCount,
        names: overdue.map((department) => department.name).join(', '),
        compare: last && `vs ${last.overdueCount} last time`,
      },
      coverage: {
        value: results.coverage,
        detail: `${results.onTimeCount} of ${total} on time`,
        compare: last && `vs ${last.coverage}`,
      },
      median: {
        // null when nobody acknowledged, so the screen can say so
        value: results.medianMinutes === null ? null : formatMinutes(results.medianMinutes),
        detail: `To acknowledge, ${acknowledgedCount} of ${total}`,
        compare: last && last.medianMinutes !== null ? `vs ${formatMinutes(last.medianMinutes)}` : null,
      },
      recovery: {
        value: results.recoveryMinutes === null ? 'Pending' : formatMinutes(results.recoveryMinutes),
        detail:
          results.recoveryMinutes === null
            ? `Practice recovery started ${endedTime} · ${doneCount} of ${total} done`
            : `${total === 1 ? '1 of 1' : `All ${total}`} finished back-entry`,
        compare: last && last.recoveryMinutes !== null ? `vs ${formatMinutes(last.recoveryMinutes)}` : null,
      },
      deadlineText: `Deadline ${formatMinutes(deadlineMinutes)}`,
      scaleMinutes,
      departments: departments.map((department) => {
        const { id, name, responseMinutes, minutesLate } = department;
        const lateText = minutesLate > 0 ? ` · ${formatMinutes(minutesLate)} late` : '';
        return {
          id,
          name,
          responseMinutes, // null if it never acknowledged: no bar
          timeText: responseMinutes === null ? 'Never acknowledged' : `${formatMinutes(responseMinutes)}${lateText}`,
          isLate: minutesLate > 0,
          who: describeWho(department, deadlinePassed),
        };
      }),
      events: buildTimeline({ drill, systemNames, departments, overdue, deadlineAt, deadlinePassed, timeZone }),
    },
  };
});

// The newest 5 drills that have ended, for the "Past drills" list. Anyone who can open the board may see it.
resolver.define('listPastDrills', async () => {
  const { timeZone } = (await getSettings()) ?? demoHospital.settings;
  const newest = (await listActivations())
    .filter(hasEnded)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, 5);
  const drills = await Promise.all(
    newest.map(async (drill) => ({
      id: drill.id,
      systemNames: joinNames((await loadSystems(drill)).map((system) => system.name)),
      whenText: formatDateTime(drill.startedAt, timeZone), // "12 Dec, 10:42"
    }))
  );
  return { drills };
});
