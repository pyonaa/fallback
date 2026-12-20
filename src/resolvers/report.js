// Backend for the readiness report (task #37): how one drill went, compared with the last drill
// of the same system or systems. Also the list of past drills.
// Also works out and saves the drill's findings: what went wrong (Close the Gaps, task #53).
// The rules are in docs/ARCHITECTURE.md, section 3, "Readiness report" and "Review (Close the Gaps)".
// These actions are added to the command board's resolver, so manifest.yml needs no change.

import {
  getAcknowledgement,
  getActivation,
  getDepartment,
  getFinding,
  getRecoveryTask,
  getSettings,
  listAcknowledgements,
  listActivations,
  saveFinding,
} from '../storage';
import demoHospital from '../demo/demo-hospital.json';
import {
  ACKNOWLEDGED_HOW,
  countText,
  findProcedures,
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

// A response time or the median, in whole minutes rounded down: "6 min", or "Under 1 min" for 0.
// Rounded down, so a department that was on time never shows as many minutes as the deadline.
const formatResponse = (minutes) => (minutes < 1 ? 'Under 1 min' : formatMinutes(minutes));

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
// The median is rounded down, like the response times (see formatResponse). Recovery time is rounded up.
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
    medianMinutes: medianTime === null ? null : Math.floor(medianTime / MINUTE),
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
// responseMinutes (rounded up, for the bar) and responseText are null if it never acknowledged.
const loadDepartment = async (acknowledgement, drill, deadlineAt) => {
  const { departmentId, acknowledgedAt, acknowledgedBy, acknowledgedHow, recordedByAccountId } = acknowledgement;
  // A department deleted from setup since the drill shows its ID as its name, with no coordinator or backup
  const department = (await getDepartment(departmentId)) ?? { id: departmentId, name: departmentId };
  const acknowledgedTime = acknowledgedAt ? Date.parse(acknowledgedAt) : null;
  const isLate = acknowledgedTime !== null && acknowledgedTime >= deadlineAt;
  const responseTime = acknowledgedTime === null ? null : acknowledgedTime - Date.parse(drill.startedAt);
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
    responseMinutes: responseTime === null ? null : Math.ceil(responseTime / MINUTE),
    responseText: responseTime === null ? null : formatResponse(Math.floor(responseTime / MINUTE)),
    // Rounded up, so someone 30 seconds late is never "0 min late".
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
// Backups asked at the same time share one sentence: "Ward 3B's and Laboratory's backups were asked at 10:55."
const deadlineEventText = (overdue, timeZone) => {
  const askedTogether = {}; // the departments whose backup was asked at each clock time, e.g. "10:55"
  overdue
    .filter((department) => department.backup && department.escalatedAt)
    .forEach((department) => {
      const time = formatClockTime(department.escalatedAt, timeZone);
      askedTogether[time] ??= [];
      askedTogether[time].push(department);
    });
  const asked = Object.entries(askedTogether).map(([time, group]) =>
    group.length === 1
      ? `${group[0].name}'s backup, ${group[0].backup.name}, was asked at ${time}.`
      : `${joinNames(group.map((department) => `${department.name}'s`))} backups were asked at ${time}.`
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

// True if a procedure was already due for review on the day the drill started.
// approvedOn and drillDay are days like "2026-12-20", read as UTC so the server's own clock can't shift them.
const isOutdated = (approvedOn, reviewMonths, drillDay) => {
  const reviewDue = new Date(approvedOn);
  const dayOfMonth = reviewDue.getUTCDate();
  reviewDue.setUTCMonth(reviewDue.getUTCMonth() + reviewMonths);
  // 31 Jan + 1 month lands in March, because there is no 31 Feb. Day 0 goes back to the last day of February.
  if (reviewDue.getUTCDate() !== dayOfMonth) reviewDue.setUTCDate(0);
  return reviewDue <= new Date(drillDay);
};

// Works out what went wrong in a drill, ready to save. The order is always the same: by type, then by
// department name. So if two people open the report at the same moment, both number the findings the same way.
const buildFindings = async ({ drill, systems, departments, deadlinePassed, reviewMonths, timeZone }) => {
  const sorted = [...departments].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  // Departments deleted from setup have no coordinator. We can't check their setup, so they are left out.
  const inSetup = sorted.filter((department) => department.coordinator);

  const late = sorted
    .filter((department) => department.minutesLate > 0)
    .map((department) => ({
      type: 'late',
      department,
      text: `Acknowledged ${formatMinutes(department.minutesLate)} late${department.byBackup ? ', by the backup coordinator' : ''}.`,
    }));

  const never = sorted
    .filter((department) => !department.acknowledgedAt)
    .map((department) => ({
      type: 'never-acknowledged',
      department,
      text: "Didn't acknowledge before the drill ended.",
    }));

  const noBackup = inSetup
    .filter((department) => !department.backup)
    .map((department) => {
      // If the drill ended before the deadline, a department that never acknowledged wasn't overdue yet
      const wentOverdue = department.minutesLate > 0 || (!department.acknowledgedAt && deadlinePassed);
      return {
        type: 'no-backup',
        department,
        text: wentOverdue
          ? `No backup coordinator, so nobody could be asked when ${department.name} went overdue.`
          : 'No backup coordinator in setup.',
      };
    });

  // The day the drill started on the hospital's clock. "en-CA" writes it as "2026-12-20".
  const drillDay = new Date(drill.startedAt).toLocaleDateString('en-CA', { timeZone });
  const sortedSystems = [...systems].sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const outdated = (
    await Promise.all(
      inSetup.map(async (department) =>
        // findProcedures gives only procedures that are mapped to one of the drill's systems
        (await findProcedures(sortedSystems, department.id))
          .filter((procedure) => isOutdated(procedure.approvedOn, reviewMonths, drillDay))
          .map(({ systemId, systemName, version, approvedOn }) => {
            const approvedDate = new Date(approvedOn).toLocaleDateString('en-GB', {
              day: 'numeric',
              month: 'short',
              year: 'numeric',
              timeZone: 'UTC',
            });
            return {
              type: 'outdated-procedure',
              department,
              systemId,
              text:
                `${systems.length > 1 ? `${systemName} procedure` : 'Procedure'} ${version} was approved on ${approvedDate}. ` +
                `Procedures are reviewed every ${countText(reviewMonths, 'month')}.`,
            };
          })
      )
    )
  ).flat();

  const createdAt = new Date().toISOString();
  return [...late, ...never, ...noBackup, ...outdated].map(({ type, department, systemId, text }, index) => ({
    activationId: drill.id,
    n: index + 1,
    type,
    departmentId: department.id,
    departmentName: department.name,
    systemId: systemId ?? null, // only an outdated procedure belongs to a system
    text,
    jiraTaskKey: null, // filled in once a Jira task is created (task #54)
    createdAt,
  }));
};

// A drill's findings. The first time, they are worked out and saved. After that, the saved ones are read.
// They are read one by one, because a list can be a moment out of date.
// details: what buildFindings needs. A drill without findings saves nothing and is worked out again next time.
const loadFindings = async (details) => {
  const { drill } = details;
  const saved = [];
  let finding = await getFinding(drill.id, 1);
  while (finding) {
    saved.push(finding);
    finding = await getFinding(drill.id, saved.length + 1);
  }
  if (saved.length > 0) return saved;

  const findings = await buildFindings(details);
  if (findings.length > 0) {
    // Finding 1 is saved last, because it tells the next visit that all of them are saved.
    // If a save fails before that, opening the report again saves them all again.
    const [first, ...others] = findings;
    await Promise.all(others.map(saveFinding));
    await saveFinding(first);
  }
  return findings;
};

// Everything the report screen shows, ready to display. payload: { activationId }
// Anyone who can open the command board may see it. No account IDs are sent.
// The first time it runs for a drill, it also saves the drill's findings (see loadFindings).
// Returns { report }, or { error } when there is no report for that ID
// (shown in red, or in blue with isInformation: true).
resolver.define('getReadinessReport', async ({ payload }) => {
  const activationId = payload?.activationId;
  const drill = typeof activationId === 'string' && activationId ? await getActivation(activationId) : null;
  if (drill?.type !== 'drill') return { error: 'This drill no longer exists. Reload the page.' };
  // Nothing went wrong, so isInformation makes the screen show this in blue, not red
  if (!hasEnded(drill)) return { error: "This drill hasn't ended yet, so it has no report.", isInformation: true };

  // Same defaults as the Settings tab when nothing is saved yet
  const { ackDeadlineMinutes, procedureReviewMonths, timeZone } = (await getSettings()) ?? demoHospital.settings;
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
  const findings = await loadFindings({
    drill,
    systems,
    departments,
    deadlinePassed,
    reviewMonths: procedureReviewMonths,
    timeZone,
  });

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
        value: results.medianMinutes === null ? null : formatResponse(results.medianMinutes),
        detail: `To acknowledge, ${acknowledgedCount} of ${total}`,
        compare: last && last.medianMinutes !== null ? `vs ${formatResponse(last.medianMinutes).toLowerCase()}` : null,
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
        const { id, name, responseMinutes, responseText, minutesLate } = department;
        const lateText = minutesLate > 0 ? ` · ${formatMinutes(minutesLate)} late` : '';
        return {
          id,
          name,
          responseMinutes, // null if it never acknowledged: no bar
          timeText: responseMinutes === null ? 'Never acknowledged' : `${responseText}${lateText}`,
          isLate: minutesLate > 0,
          who: describeWho(department, deadlinePassed),
        };
      }),
      events: buildTimeline({ drill, systemNames, departments, overdue, deadlineAt, deadlinePassed, timeZone }),
      findings: {
        title:
          findings.length > 0
            ? `${countText(findings.length, 'finding')} to fix before the next drill`
            : 'No findings to fix',
        detail:
          findings.length > 0
            ? 'Fallback compared the drill with your setup rules.'
            : 'Every department acknowledged on time and every setup rule was met.',
        items: findings.map(({ n, type, departmentName, text }) => ({ n, type, departmentName, text })),
      },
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
