import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import {
  acknowledgeDepartment,
  createActivation,
  deleteAcknowledgement,
  deleteActivation,
  getAcknowledgement,
  getActivation,
  getDepartment,
  getMapping,
  getPhoneTree,
  getProcedure,
  getRecoveryTask,
  getSettings,
  getSystem,
  listAcknowledgements,
  listActivations,
  listDepartments,
  listMappings,
  listProcedures,
  listSystems,
  saveAcknowledgement,
  saveActivation,
  saveRecoveryTask,
  updateActivationIfStatus,
} from '../storage';
import demoHospital from '../demo/demo-hospital.json';
import { startRecovery } from '../triggers/incident';
import { isJiraAdmin } from './setup';

// Exported so src/resolvers/report.js can add the readiness report's actions to it (task #37)
export const resolver = new Resolver();

resolver.define('getText', (req) => {
  console.log(req);
  return 'Hello, world!';
});

// ----- Command board (task #27) -----
// Pieces marked "export" are shared with the portal banner (src/resolvers/portal.js).

// "10:52" on a 24-hour clock, in the hospital's time zone
export const formatClockTime = (isoTime, timeZone) =>
  isoTime &&
  new Date(isoTime).toLocaleTimeString('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone,
  });

// "12 Dec" on the hospital's clock
export const formatDayMonth = (isoTime, timeZone) =>
  new Date(isoTime).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone });

// "12 Dec, 18:40" on the hospital's clock
export const formatDateTime = (isoTime, timeZone) =>
  `${formatDayMonth(isoTime, timeZone)}, ${formatClockTime(isoTime, timeZone)}`;

// True when the time falls on today's date on the hospital's clock. "en-CA" writes dates as 2026-12-12.
const isToday = (isoTime, timeZone) => {
  const dayOf = (time) => new Date(time).toLocaleDateString('en-CA', { timeZone });
  return dayOf(isoTime) === dayOf(Date.now());
};

// "18:40" for today, or "12 Dec, 18:40" for another day
const formatTimeOrDate = (isoTime, timeZone) =>
  isToday(isoTime, timeZone) ? formatClockTime(isoTime, timeZone) : formatDateTime(isoTime, timeZone);

// "ICU", "ICU and Ward 3B", or "Emergency, ICU and Ward 3B"
export const joinNames = (names) =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

// The downtime or drill that started most recently. Scheduled, recovering and closed ones are left out.
// An active incident always comes first, so a planned downtime that starts during one doesn't hide it.
export const newestActive = (activations) =>
  activations
    .filter((item) => item.status === 'active')
    .sort((a, b) => Boolean(b.incidentKey) - Boolean(a.incidentKey) || b.startedAt.localeCompare(a.startedAt))[0];

// What the board and the portal show: the newest active downtime or drill,
// or if none is active, the newest one still in recovery (task #31)
export const newestShown = (activations) =>
  newestActive(activations) ??
  activations
    .filter((item) => item.status === 'recovering')
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];

// "14:00 today", "14:00 tomorrow" or "14:00, 17 Dec", in the hospital's time zone
export const formatDueTime = (isoTime, timeZone, now) => {
  const day = (time) => new Date(time).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone });
  const clock = formatClockTime(isoTime, timeZone);
  if (day(isoTime) === day(now)) return `${clock} today`;
  if (day(isoTime) === day(now + 24 * 60 * 60 * 1000)) return `${clock} tomorrow`;
  return `${clock}, ${day(isoTime)}`;
};

// One department's back-entry task, ready to show. The board and the portal both use this.
// Counts only, never patient details.
export const describeRecoveryTask = (task, timeZone, now) => {
  const doneTime = formatClockTime(task.doneAt, timeZone) ?? null;
  let progressText = `${task.formsEntered} of ${task.formsTotal} forms entered`;
  if (doneTime) progressText = `Done ${doneTime}`;
  else if (task.formsTotal === null) progressText = 'Not started';
  return {
    formsEntered: task.formsEntered,
    formsTotal: task.formsTotal,
    progressText,
    doneTime,
    dueText: formatDueTime(task.deadline, timeZone, now),
    isLate: !task.doneAt && now >= Date.parse(task.deadline),
  };
};

// The affected systems. A system deleted since then shows its ID as its name.
export const loadSystems = (activation) =>
  Promise.all(
    activation.systemIds.map(async (systemId) => (await getSystem(systemId)) ?? { id: systemId, name: systemId })
  );

// A department's procedures for the affected systems.
// A department mapped to two affected systems sees both procedures.
export const findProcedures = async (systems, departmentId) => {
  const procedures = await Promise.all(
    systems.map(async (system) => {
      if (!(await getMapping(system.id, departmentId))) return null;
      const procedure = await getProcedure(departmentId, system.id);
      return procedure && { ...procedure, title: procedure.title || system.name, systemName: system.name };
    })
  );
  return procedures.filter(Boolean);
};

// "1 department" or "4 departments"
export const countText = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// How a department acknowledged, in the board's words. Saving acknowledgements is task #28.
// An advance acknowledgement (task #30) uses the words for where it came from (advanceFrom).
// Downtime Coach (task #38) uses the same words as the portal and the incident panel.
export const ACKNOWLEDGED_HOW = { portal: 'from the portal', board: 'recorded on the board', agent: 'through Downtime Coach' };

const acknowledgedEventText = ({ name, acknowledgedBy, acknowledgedHow, advanceFrom }) => {
  if (acknowledgedHow === 'advance' && advanceFrom === 'portal') {
    return `${name} acknowledged in advance from the portal (${acknowledgedBy}).`;
  }
  if (acknowledgedHow === 'advance') return `${name} acknowledged in advance on the board for ${acknowledgedBy}.`;
  if (acknowledgedHow === 'portal') return `${name} acknowledged from the portal (${acknowledgedBy}).`;
  if (acknowledgedHow === 'board') return `${name} acknowledged on the board for ${acknowledgedBy}.`;
  if (acknowledgedHow === 'agent') return `${name} acknowledged through Downtime Coach (${acknowledgedBy}).`;
  return `${name} acknowledged (${acknowledgedBy}).`;
};

// The note on an acknowledged card for an advance acknowledgement:
// "Carla Dimaano · from the portal, 18:20", or with the date, "Carla Dimaano · from the portal, 12 Dec, 18:20"
const advanceNote = (acknowledgement, when) =>
  `${acknowledgement.acknowledgedBy} · ${ACKNOWLEDGED_HOW[acknowledgement.advanceFrom]}, ${when}`;

// One row for departments that passed the deadline in the same 5-minute check, e.g.
// "Ward 3B and ICU passed the deadline. Backup Miguel Soriano asked; ICU has no backup."
const escalationEventText = (group) => {
  const withBackup = group.filter((department) => department.backup);
  const withoutBackup = group.filter((department) => !department.backup);
  const parts = [];
  if (withBackup.length > 0) {
    const backupNames = joinNames(withBackup.map((department) => department.backup.name));
    parts.push(`${withBackup.length === 1 ? 'Backup' : 'Backups'} ${backupNames} asked`);
  }
  if (withoutBackup.length > 0) {
    const names = joinNames(withoutBackup.map((department) => department.name));
    parts.push(`${names} ${withoutBackup.length === 1 ? 'has' : 'have'} no backup`);
  }
  return `${joinNames(group.map((department) => department.name))} passed the deadline. ${parts.join('; ')}.`;
};

// The activity log, built from the times saved on the downtime and its departments. Newest first.
// A planned downtime that hasn't started yet has no start event.
const buildEvents = (activation, systemNames, departments) => {
  const events = [];

  // The frontend shows "by" and the admin's name next to it (UI Kit's User component)
  if (activation.type === 'planned') {
    events.push({
      at: activation.scheduledAt,
      text: `Scheduled. ${countText(activation.departmentIds.length, 'department')} can acknowledge in advance.`,
      scheduledByAccountId: activation.scheduledByAccountId,
    });
  }

  if (activation.startedAt) {
    const activated = `${countText(departments.length, 'department')} activated.`;
    let startText = `Incident ${activation.incidentKey} raised for ${systemNames}. ${activated}`;
    if (activation.type === 'drill') startText = `Drill started: ${systemNames}. ${activated}`;
    if (activation.type === 'planned') {
      const inAdvance = departments.filter((department) => department.acknowledgedHow === 'advance').length;
      startText = `${activation.name} started. ${inAdvance} of ${countText(departments.length, 'department')} acknowledged in advance.`;
    }
    events.push({ at: activation.startedAt, text: startText });
  }

  departments
    .filter((department) => department.acknowledgedAt)
    .forEach((department) =>
      events.push({ at: department.acknowledgedAt, text: acknowledgedEventText(department) })
    );

  // One 5-minute check gives all the departments it escalates the same "escalated at" time
  const escalatedTogether = {};
  departments
    .filter((department) => department.escalatedAt)
    .forEach((department) => {
      escalatedTogether[department.escalatedAt] ??= [];
      escalatedTogether[department.escalatedAt].push(department);
    });
  Object.entries(escalatedTogether).forEach(([at, group]) =>
    events.push({ at, text: escalationEventText(group), overdue: true })
  );

  // Saved times are ISO text (like "2026-12-14T02:52:00.000Z"), which sorts correctly as text
  return events.sort((a, b) => b.at.localeCompare(a.at));
};

// "Sun 20 Dec" on the hospital's clock
export const formatShortDate = (isoTime, timeZone) =>
  new Date(isoTime).toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone });

// "Sun 20 Dec, 01:00 to 03:00", or "Sun 20 Dec, 23:00 to Mon 21 Dec, 02:00" when it ends on another day
export const formatTimeRange = (startIso, endIso, timeZone) => {
  const startDay = formatShortDate(startIso, timeZone);
  const endDay = formatShortDate(endIso, timeZone);
  const endTime = formatClockTime(endIso, timeZone);
  return `${startDay}, ${formatClockTime(startIso, timeZone)} to ${endDay === startDay ? endTime : `${endDay}, ${endTime}`}`;
};

// Scheduled planned downtimes, soonest first, for the "Upcoming planned downtime" card (task #30).
// One stuck as "cancelling" is listed too, so an admin can press Cancel again. "saving" ones never are.
const listUpcoming = (activations, timeZone) =>
  Promise.all(
    activations
      .filter((item) => item.type === 'planned' && ['scheduled', 'cancelling'].includes(item.status))
      .sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart))
      .map(async (plan) => {
        const acknowledgements = await listAcknowledgements(plan.id);
        return {
          id: plan.id,
          name: plan.name,
          whenText: formatTimeRange(plan.scheduledStart, plan.scheduledEnd, timeZone),
          departmentCount: plan.departmentIds.length,
          acknowledgedCount: acknowledgements.filter((item) => item.status === 'acknowledged').length,
          isCancelling: plan.status === 'cancelling',
        };
      })
  );

// One department on the board: its acknowledgement, its contacts and its procedures
const loadDepartmentCard = async (acknowledgement, systems) => {
  const { departmentId } = acknowledgement;
  const department = await getDepartment(departmentId);
  return {
    ...acknowledgement,
    id: departmentId,
    name: department.name,
    coordinator: department.coordinator,
    backup: department.backup ?? null,
    procedures: await findProcedures(systems, departmentId),
  };
};

// The planned board (task #30): a scheduled planned downtime before it starts.
// Nothing here is ever overdue, and nobody has been stood down yet.
const buildPlannedBoard = async (plan, timeZone, now) => {
  const systems = await loadSystems(plan);
  const systemNames = joinNames(systems.map((system) => system.name));

  const acknowledgements = await listAcknowledgements(plan.id);
  const departments = await Promise.all(
    acknowledgements.map(async (acknowledgement) => ({
      ...(await loadDepartmentCard(acknowledgement, systems)),
      // The lozenge shows the date ("12 Dec") and the note shows the time
      acknowledgedLabel: acknowledgement.acknowledgedAt && formatDayMonth(acknowledgement.acknowledgedAt, timeZone),
      acknowledgedNote:
        acknowledgement.acknowledgedAt &&
        advanceNote(acknowledgement, formatClockTime(acknowledgement.acknowledgedAt, timeZone)),
      escalatedTime: null,
    }))
  );
  departments.sort((a, b) => a.name.localeCompare(b.name));

  const startDay = formatShortDate(plan.scheduledStart, timeZone);
  const endDay = formatShortDate(plan.scheduledEnd, timeZone);
  const endTime = formatClockTime(plan.scheduledEnd, timeZone);

  return {
    id: plan.id,
    name: plan.name,
    // Only when the name was typed, because the automatic name already says which systems
    systemNames: plan.name === `${systemNames} planned downtime` ? null : systemNames,
    whenText: formatTimeRange(plan.scheduledStart, plan.scheduledEnd, timeZone),
    timeZone,
    // Rounded up, so the last minute reads "1 min". 0 or less: the 5-minute check starts it any minute.
    minutesUntilStart: Math.ceil((Date.parse(plan.scheduledStart) - now) / 60000),
    durationMinutes: Math.round((Date.parse(plan.scheduledEnd) - Date.parse(plan.scheduledStart)) / 60000),
    startTime: formatClockTime(plan.scheduledStart, timeZone),
    // With the date when it ends on another day than it starts
    recoveryTime: endDay === startDay ? endTime : `${endDay}, ${endTime}`,
    // For the Cancel dialog
    acknowledgedCount: departments.filter((department) => department.status === 'acknowledged').length,
    departments,
    events: buildEvents(plan, systemNames, departments).map((event) => ({
      ...event,
      time: formatDateTime(event.at, timeZone),
    })),
  };
};

// Everything the command board shows, for the downtime or drill that started most recently,
// or the newest one in recovery if none is active (see newestShown).
// Scheduled (not started yet) and closed ones are left out.
// Asked once when the board opens. It only decides whether Start drill and Schedule downtime show;
// the real check happens when those are built (#30, #36).
resolver.define('checkAdmin', async () => ({ isAdmin: await isJiraAdmin() }));

// The "upcoming" list, and the planned board of planId if it is still scheduled (or null)
const loadPlanned = async (activations, planId, timeZone, now) => {
  // A direct read, because a list can be a moment out of date (it may just have been cancelled)
  const plan = typeof planId === 'string' ? await getActivation(planId) : null;
  return {
    upcoming: await listUpcoming(activations, timeZone),
    plan: plan?.type === 'planned' && plan.status === 'scheduled' ? await buildPlannedBoard(plan, timeZone, now) : null,
  };
};

// payload: { planId } (optional) asks for the planned board of that downtime too.
// "upcoming" and "plan" are only sent while nothing is active (nothing at all, or a downtime in recovery),
// and the plan only while that downtime is still scheduled.
resolver.define('getCommandBoard', async ({ payload }) => {
  // Same defaults as the Settings tab when nothing is saved yet
  const { ackDeadlineMinutes, backEntryDeadlineHours, timeZone } = (await getSettings()) ?? demoHospital.settings;
  const formatTime = (isoTime) => formatClockTime(isoTime, timeZone);

  const now = Date.now();
  // Lets the board say how old its data is if a later refresh fails
  const loadedTime = formatTime(new Date(now).toISOString());

  const activations = await listActivations();
  const activation = newestShown(activations);
  if (!activation) {
    // No drill can start while a downtime is active or still in recovery.
    // A scheduled planned downtime doesn't block it.
    const anythingRunning = activations.some((item) => ['active', 'recovering'].includes(item.status));
    return {
      activation: null,
      anythingRunning,
      loadedTime,
      ...(await loadPlanned(activations, payload?.planId, timeZone, now)),
    };
  }

  const startedAt = Date.parse(activation.startedAt);
  const deadlineAt = startedAt + ackDeadlineMinutes * 60 * 1000;

  const systems = await loadSystems(activation);
  const systemNames = joinNames(systems.map((system) => system.name));

  const acknowledgements = await listAcknowledgements(activation.id);
  const departments = await Promise.all(
    acknowledgements.map(async (acknowledgement) => {
      const inAdvance = acknowledgement.acknowledgedHow === 'advance';
      return {
        ...(await loadDepartmentCard(acknowledgement, systems)),
        // The 5-minute check can run late, so a department still waiting after the deadline counts as overdue
        status:
          acknowledgement.status === 'waiting' && now >= deadlineAt ? 'overdue' : acknowledgement.status,
        // A planned downtime's advance acknowledgements show "In advance" instead of a time
        acknowledgedLabel: inAdvance ? 'In advance' : formatTime(acknowledgement.acknowledgedAt),
        acknowledgedNote: inAdvance
          ? advanceNote(acknowledgement, formatDateTime(acknowledgement.acknowledgedAt, timeZone))
          : [acknowledgement.acknowledgedBy, ACKNOWLEDGED_HOW[acknowledgement.acknowledgedHow]]
              .filter(Boolean)
              .join(' · '),
        escalatedTime: formatTime(acknowledgement.escalatedAt),
      };
    })
  );
  departments.sort((a, b) => a.name.localeCompare(b.name));

  // Back-entry tasks, only while recovering. Read one by one, because a direct read is always current.
  // Stood-down departments have no task.
  let backEntryDeadline = null; // every task gets the same deadline when recovery starts
  const recoveryTasks =
    activation.status !== 'recovering'
      ? []
      : (
          await Promise.all(
            departments
              .filter((department) => department.status !== 'stood down')
              .map(async (department) => {
                const task = await getRecoveryTask(activation.id, department.id);
                if (task) backEntryDeadline = task.deadline;
                return task && { id: department.id, name: department.name, ...describeRecoveryTask(task, timeZone, now) };
              })
          )
        ).filter(Boolean);

  return {
    loadedTime,
    activation: {
      id: activation.id,
      type: activation.type,
      status: activation.status,
      incidentKey: activation.incidentKey ?? null,
      name: activation.name ?? null, // planned downtimes only
      systemNames,
      startedTime: formatTime(activation.startedAt),
      endedTime: formatTime(activation.endedAt) ?? null,
    },
    recoveryTasks,
    // The back-entry deadline, e.g. "Tue 22 Dec, 16:18", and whole hours left (rounded down, never below 0).
    // Both null when there are no back-entry tasks.
    deadlineText: backEntryDeadline
      ? `${formatShortDate(backEntryDeadline, timeZone)}, ${formatClockTime(backEntryDeadline, timeZone)}`
      : null,
    hoursLeft: backEntryDeadline ? Math.max(0, Math.floor((Date.parse(backEntryDeadline) - now) / 3600000)) : null,
    minutesSinceStart: Math.max(0, Math.floor((now - startedAt) / 60000)),
    deadlineMinutes: ackDeadlineMinutes,
    backEntryDeadlineHours, // for the End drill pop-up
    deadlineTime: formatTime(new Date(deadlineAt).toISOString()),
    deadlinePassed: now >= deadlineAt,
    // Rounded up, so the first overdue minute reads "1 min late", never 0
    minutesLate: Math.max(1, Math.ceil((now - deadlineAt) / 60000)),
    departments,
    events: buildEvents(activation, systemNames, departments).map((event) => ({
      ...event,
      // A planned downtime's log goes back to before it started, so other days show their date
      time: activation.type === 'planned' ? formatTimeOrDate(event.at, timeZone) : formatTime(event.at),
    })),
    // Recovery can last a day, so admins can still see, open and cancel planned downtimes meanwhile
    ...(activation.status === 'recovering' && (await loadPlanned(activations, payload?.planId, timeZone, now))),
  };
});

// ----- Acknowledge from the board (task #28) -----

const NOT_ALLOWED = "Only this department's coordinator or backup, or the incident team, can acknowledge.";

// Who may acknowledge (docs/ARCHITECTURE.md, section 7): the department's coordinator or backup,
// or the incident team, meaning people who can edit the incident.
// Drills and planned downtimes have no incident and section 7 doesn't cover them,
// so for those anyone who can open the board may acknowledge.
const canAcknowledge = async (activation, department, accountId) => {
  if (!activation.incidentKey) return true;
  const people = [department.coordinator, department.backup].filter(Boolean);
  if (accountId && people.some((person) => person.accountId === accountId)) return true;

  // .asUser() makes Jira answer about the person who pressed the button
  const response = await api
    .asUser()
    .requestJira(
      route`/rest/api/3/mypermissions?issueKey=${activation.incidentKey}&permissions=EDIT_ISSUES`
    );
  if (!response.ok) {
    // For example a missing scope (permission) in manifest.yml shows up here, in "forge logs"
    throw new Error(
      `Couldn't check edit permission on ${activation.incidentKey} (status ${response.status})`
    );
  }
  const data = await response.json();
  return data.permissions?.EDIT_ISSUES?.havePermission === true;
};

const CANCELLED = 'This downtime was cancelled.';

// Saves an acknowledgement after the checks the board and the portal share. Only the first one counts.
// whoIsAcknowledging(activation, department) gives the name to save as acknowledgedBy,
// or nothing if this person isn't allowed. how is 'board' or 'portal'.
// A planned downtime that hasn't started yet can be acknowledged in advance (task #30):
// that saves acknowledgedHow 'advance', and advanceFrom 'board' or 'portal'.
// Returns { ok: true }, { error } (shown to the person), or
// { alreadyAcknowledged: { by, time } } when someone else was first.
export const acknowledgeFor = async ({ activationId, departmentId, accountId, how, whoIsAcknowledging }) => {
  const activation = activationId && (await getActivation(activationId));
  // Gone, or being cancelled right now
  if (!activation || activation.status === 'cancelling') return { error: CANCELLED };
  if (!['active', 'scheduled'].includes(activation.status)) return { error: 'This downtime is no longer active.' };

  const current = await getAcknowledgement(activationId, departmentId);
  if (!current) {
    // A cancel deletes a planned downtime's acknowledgements before the downtime itself
    if (activation.type === 'planned') return { error: CANCELLED };
    throw new Error(`${departmentId} isn't part of ${activationId}`);
  }
  const department = await getDepartment(departmentId);
  const acknowledgedBy = await whoIsAcknowledging(activation, department);
  if (!acknowledgedBy) return { error: NOT_ALLOWED };

  const { timeZone } = (await getSettings()) ?? demoHospital.settings;
  // Tells the person who acknowledged first, and when ("18:20", or "18:20 on 12 Dec" if not today).
  // Both screens show it as "acknowledged at 18:20 on 12 Dec, just before you".
  const answerFor = (record) => {
    if (!record) return { error: CANCELLED }; // the cancel deleted it during the press
    if (record.status === 'acknowledged') {
      const { acknowledgedAt } = record;
      const time = formatClockTime(acknowledgedAt, timeZone);
      return {
        alreadyAcknowledged: {
          by: record.acknowledgedBy,
          time: isToday(acknowledgedAt, timeZone) ? time : `${time} on ${formatDayMonth(acknowledgedAt, timeZone)}`,
        },
      };
    }
    if (record.status === 'stood down') return { error: 'This department has been stood down.' };
    throw new Error(`${activationId}:${departmentId} can't be acknowledged (${record.status})`);
  };

  // Only waiting and overdue departments can be acknowledged
  if (!['waiting', 'overdue'].includes(current.status)) return answerFor(current);

  const inAdvance = activation.status === 'scheduled';
  const result = await acknowledgeDepartment(current, {
    acknowledgedAt: new Date().toISOString(),
    acknowledgedBy,
    acknowledgedHow: inAdvance ? 'advance' : how,
    ...(inAdvance && { advanceFrom: how }),
    recordedByAccountId: accountId,
  });
  return result.saved ? { ok: true } : answerFor(result.previous);
};

// Records that a department phoned in, on its behalf. payload: { activationId, departmentId }
resolver.define('acknowledge', ({ payload, context }) =>
  acknowledgeFor({
    activationId: payload?.activationId,
    departmentId: payload?.departmentId,
    accountId: context.accountId,
    how: 'board',
    // The incident team records it for the department, so the coordinator's name is saved
    whoIsAcknowledging: async (activation, department) =>
      (await canAcknowledge(activation, department, context.accountId)) ? department.coordinator.name : null,
  })
);

// ----- Back-entry progress (task #31) -----

// Turns what was typed into a whole number of 0 or more, or null if it isn't one
// (empty, negative, a decimal or not a number at all)
const toCount = (value) => (/^\d+$/.test(String(value ?? '').trim()) ? Number(value) : null);

// Closes the downtime once every department's back-entry is done.
// Each task is read directly, because a list can be a moment out of date.
const closeIfAllDone = async (activation) => {
  const departments = (await listAcknowledgements(activation.id)).filter(
    (acknowledgement) => acknowledgement.status !== 'stood down'
  );
  const tasks = await Promise.all(
    departments.map(({ departmentId }) => getRecoveryTask(activation.id, departmentId))
  );
  if (tasks.every((task) => task?.doneAt)) {
    await saveActivation({ ...activation, status: 'closed' });
    console.log(`${activation.id}: every department's back-entry is done, so the downtime is closed`);
  }
};

// Saves a department's back-entry counts, e.g. 32 of 40 forms entered. The board and the portal share this.
// mayLog(activation, department) says whether this person may log for that department.
// When forms entered reaches total forms, the task is done and can't be changed any more.
// Returns { ok: true } or { error } (shown to the person).
export const logRecoveryFor = async ({ activationId, departmentId, formsEntered, formsTotal, mayLog }) => {
  const activation = activationId && (await getActivation(activationId));
  if (activation?.status !== 'recovering') return { error: 'Back-entry for this downtime has already closed.' };

  const entered = toCount(formsEntered);
  const total = toCount(formsTotal);
  if (entered === null || total === null) return { error: 'Enter whole numbers of 0 or more.' };
  if (entered > total) return { error: "Forms entered can't be more than total forms." };

  const task = await getRecoveryTask(activationId, departmentId);
  if (!task) throw new Error(`${departmentId} has no back-entry task in ${activationId}`);
  if (task.doneAt) return { error: "This department's back-entry is already done." };

  const department = await getDepartment(departmentId);
  if (!(await mayLog(activation, department))) {
    return { error: "Only this department's coordinator or backup, or the incident team, can log back-entry." };
  }

  // If two people save the same department at the same moment, the last save wins.
  // Fine for counts; a "first save wins" check like acknowledgeDepartment's if that ever matters.
  const isDone = entered === total;
  await saveRecoveryTask({
    ...task,
    formsEntered: entered,
    formsTotal: total,
    doneAt: isDone ? new Date().toISOString() : null,
  });
  if (isDone) await closeIfAllDone(activation);
  return { ok: true };
};

// Logs back-entry counts from the board. payload: { activationId, departmentId, formsEntered, formsTotal }
// Same people as for acknowledging (docs/ARCHITECTURE.md, section 7).
resolver.define('logRecovery', ({ payload, context }) =>
  logRecoveryFor({
    activationId: payload?.activationId,
    departmentId: payload?.departmentId,
    formsEntered: payload?.formsEntered,
    formsTotal: payload?.formsTotal,
    mayLog: (activation, department) => canAcknowledge(activation, department, context.accountId),
  })
);

// ----- Planned downtime (task #30) -----
// Only Jira admins may schedule or cancel (docs/ARCHITECTURE.md, section 7).
// The check happens here in the backend, because hiding a button on screen is not enough.

const ADMIN_ONLY = 'Only Jira admins can schedule or cancel planned downtime.';

// "21:50, Sat 12 Dec" on the hospital's clock
const formatDayAndTime = (isoTime, timeZone) =>
  `${formatClockTime(isoTime, timeZone)}, ${formatShortDate(isoTime, timeZone)}`;

// Turns a date ("2026-12-20") and time ("14:07") on the hospital's clock into a UTC time,
// like "2026-12-20T06:07:00.000Z". Uses only what is built into Node, no extra package.
// Returns null if it isn't a real date and time, or if that time doesn't exist in the
// time zone (the hour that is skipped when clocks go forward for summer time).
const hospitalTimeToUtc = (date, time, timeZone) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(time)) return null;
  const [year, month, day] = date.split('-').map(Number);
  const [hour, minute] = time.split(':').map(Number);
  // The same clock reading, as if the hospital were on UTC
  const asIfUtc = Date.UTC(year, month - 1, day, hour, minute);
  // Catches dates and times that don't exist, like 31 Feb or 24:00
  if (new Date(asIfUtc).toISOString().slice(0, 16) !== `${date}T${time}`) return null;

  // How far the hospital's clock is ahead of UTC at a given moment, in milliseconds.
  // hourCycle 'h23' makes midnight "00", not "24".
  const hospitalClock = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const offsetAt = (moment) => {
    const parts = Object.fromEntries(
      hospitalClock.formatToParts(moment).map(({ type, value }) => [type, value])
    );
    return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute) - moment;
  };

  // Worked out twice, because the offset can change on the day the clocks change
  let moment = asIfUtc - offsetAt(asIfUtc);
  moment = asIfUtc - offsetAt(moment);
  // If the hospital's clock doesn't show the time asked for, that time doesn't exist there
  if (moment + offsetAt(moment) !== asIfUtc) return null;
  return new Date(moment).toISOString();
};

// Waits for every promise to finish, even if some fail, then throws the first failure.
// Unlike Promise.all, nothing is still running in the background when the error comes back.
const waitForAll = async (promises) => {
  const failed = (await Promise.allSettled(promises)).find((result) => result.status === 'rejected');
  if (failed) throw failed.reason;
};

// Deletes a planned downtime: its acknowledgements first, the activation last.
// While the activation is still there, its plan number isn't used again,
// so a new plan can never pick up an old acknowledgement.
// If a delete fails, it stops with an error, and running it again deletes what is left.
const removePlan = async (activation) => {
  await waitForAll(
    activation.departmentIds.map((departmentId) => deleteAcknowledgement(activation.id, departmentId))
  );
  await deleteActivation(activation.id);
};

// What the Schedule downtime form needs: the hospital's time zone, and each system with the
// departments mapped to it, so the form can list who will be reached before saving.
// Only names and work extensions are sent, never account IDs.
resolver.define('getScheduleOptions', async () => {
  if (!(await isJiraAdmin())) return { error: ADMIN_ONLY };
  const { timeZone } = (await getSettings()) ?? demoHospital.settings;
  const [systems, mappings, departments] = await Promise.all([
    listSystems(),
    listMappings(),
    listDepartments(),
  ]);
  const byName = (a, b) => a.name.localeCompare(b.name);

  return {
    timeZone,
    systems: systems
      .map((system) => ({
        id: system.id,
        name: system.name,
        departments: mappings
          .filter((mapping) => mapping.systemId === system.id)
          .map((mapping) => departments.find((department) => department.id === mapping.departmentId))
          .filter(Boolean) // skips a mapping whose department was deleted
          .map(({ id, name, coordinator }) => ({
            id,
            name,
            coordinator: coordinator ? { name: coordinator.name, extension: coordinator.extension } : null,
          }))
          .sort(byName),
      }))
      .sort(byName),
  };
});

// Saves a planned downtime as "scheduled", with one "waiting" acknowledgement per mapped department.
// payload: { name (optional), systemIds, start: { date, time }, end: { date, time } }
// Dates look like "2026-12-20" and times like "14:07", on the hospital's clock.
// Returns { ok: true, id }, or { error, field } for something the admin can fix on the form
// (field is 'name', 'systems', 'start' or 'end'), or { error } when they aren't allowed.
resolver.define('scheduleDowntime', async ({ payload, context }) => {
  if (!(await isJiraAdmin())) return { error: ADMIN_ONLY };
  const { timeZone } = (await getSettings()) ?? demoHospital.settings;
  const formatDay = (isoTime) => formatDayAndTime(isoTime, timeZone);

  // A typed name is optional. Counted in characters, so an emoji counts as one.
  const typedName = typeof payload?.name === 'string' ? payload.name.trim() : '';
  if ([...typedName].length > 80) return { field: 'name', error: 'Keep the name to 80 characters or fewer.' };

  // Systems: at least one, and each must still exist
  const systemIds = [...new Set(Array.isArray(payload?.systemIds) ? payload.systemIds.map(String) : [])];
  if (systemIds.length === 0) return { field: 'systems', error: 'Choose at least one system.' };
  const systems = await Promise.all(systemIds.map((systemId) => getSystem(systemId)));
  if (systems.some((system) => !system)) {
    return { field: 'systems', error: 'One of the chosen systems no longer exists. Reload the page and try again.' };
  }

  // Times. Saved times are ISO text, which compares correctly as text.
  const now = new Date().toISOString();
  const scheduledStart = hospitalTimeToUtc(payload?.start?.date, payload?.start?.time, timeZone);
  if (!scheduledStart) return { field: 'start', error: `Enter a valid start date and time (${timeZone}).` };
  if (scheduledStart <= now) {
    return { field: 'start', error: `Start must be in the future. It's now ${formatDay(now)}.` };
  }
  const scheduledEnd = hospitalTimeToUtc(payload?.end?.date, payload?.end?.time, timeZone);
  if (!scheduledEnd) return { field: 'end', error: `Enter a valid end date and time (${timeZone}).` };
  if (scheduledEnd <= scheduledStart) {
    return { field: 'end', error: `End must be after the start (${formatDay(scheduledStart)}).` };
  }

  // A department mapped to two of the systems is listed once, so it acknowledges once.
  // A mapping whose department was deleted is skipped, like on the form.
  const [mappings, departments] = await Promise.all([listMappings(), listDepartments()]);
  const departmentIds = [
    ...new Set(
      mappings.filter((mapping) => systemIds.includes(mapping.systemId)).map((mapping) => mapping.departmentId)
    ),
  ].filter((departmentId) => departments.some((department) => department.id === departmentId));
  if (departmentIds.length === 0) {
    return { field: 'systems', error: 'No departments are mapped to these systems, so there is nobody to reach.' };
  }

  // Scheduled downtimes may not overlap; one ending exactly when the next starts is fine.
  // This also stops a second press of Save from saving the same downtime twice.
  const activations = await listActivations();
  const clash = activations.find(
    (item) =>
      item.status === 'scheduled' && item.scheduledStart < scheduledEnd && scheduledStart < item.scheduledEnd
  );
  if (clash) {
    return {
      field: 'start',
      error: `This overlaps "${clash.name}" (${formatDay(clash.scheduledStart)} to ${formatDay(clash.scheduledEnd)}). Choose times that don't overlap it.`,
    };
  }

  const activation = {
    type: 'planned',
    name: typedName || `${joinNames(systems.map((system) => system.name))} planned downtime`,
    systemIds,
    departmentIds,
    scheduledStart,
    scheduledEnd,
    scheduledAt: now,
    scheduledByAccountId: context.accountId,
    // "saving" keeps it hidden from the board, the portal and the 5-minute check until it is complete
    status: 'saving',
  };

  // Claims the next plan number first. If another save took it a moment ago, it tries the next one.
  const usedNumbers = activations
    .filter((item) => item.id.startsWith('plan-'))
    .map((item) => Number(item.id.slice('plan-'.length)))
    .filter(Number.isInteger);
  const firstTry = Math.max(0, ...usedNumbers) + 1;
  let id = null;
  for (let tries = 0; tries < 10 && !id; tries += 1) {
    const candidate = `plan-${firstTry + tries}`;
    if (await createActivation({ id: candidate, ...activation })) id = candidate;
  }
  if (!id) throw new Error("Couldn't find a free plan number");

  try {
    // Saved over anything already under these keys: this plan number was just claimed,
    // so anything found there could only be left over, never a real acknowledgement.
    await waitForAll(
      departmentIds.map((departmentId) =>
        saveAcknowledgement({ activationId: id, departmentId, status: 'waiting' })
      )
    );
    await saveActivation({ id, ...activation, status: 'scheduled' });
  } catch (error) {
    // Clean up in the same order as a cancel, so nothing is left for a later plan with this number
    try {
      await removePlan({ id, ...activation });
    } catch (cleanupError) {
      console.error(`${id}: couldn't clean up after a failed save:`, cleanupError);
    }
    throw error;
  }
  return { ok: true, id };
});

// Cancels a scheduled planned downtime and deletes its advance acknowledgements.
// payload: { activationId }. Returns { ok: true } or { error }.
// Safe to press again: if a cancel stopped halfway, this finishes it.
resolver.define('cancelDowntime', async ({ payload }) => {
  if (!(await isJiraAdmin())) return { error: ADMIN_ONLY };
  const activationId = payload?.activationId;
  let activation = activationId && (await getActivation(activationId));
  if (!activation) return { ok: true }; // already cancelled
  if (activation.type !== 'planned') return { error: 'Only a planned downtime can be cancelled.' };

  // "cancelling" stops the 5-minute check from starting it and stops new acknowledgements.
  // If the check starts it at this same moment, only one of the two wins.
  if (
    activation.status === 'scheduled' &&
    !(await updateActivationIfStatus(activation, 'scheduled', { status: 'cancelling' }))
  ) {
    activation = await getActivation(activationId); // see who won
    if (!activation) return { ok: true };
  }
  if (!['scheduled', 'cancelling'].includes(activation.status)) {
    return { error: "This downtime has already started, so it can't be cancelled." };
  }

  await removePlan(activation);
  return { ok: true };
});

// ----- Drills (task #36) -----
// A practice downtime marked DRILL, with no incident. Only Jira admins may start or end one
// (docs/ARCHITECTURE.md, section 7), checked here because hiding a button is not enough.

const DRILL_ADMIN_ONLY = 'Only Jira admins can start or end a drill.';

// True while a downtime or drill is active or still in recovery. Only one may run at a time.
const isRunning = (activation) => ['active', 'recovering'].includes(activation.status);

// "Sam Reyes" with "2102", or null when there is nobody. Never the account ID.
const contactFor = (person) => (person ? { name: person.name, extension: person.extension ?? null } : null);

// What the Start drill pop-up needs: each system with the departments mapped to it
// (with their coordinator and backup), the acknowledgement deadline, and whether anything is running.
resolver.define('getDrillOptions', async () => {
  if (!(await isJiraAdmin())) return { error: DRILL_ADMIN_ONLY };
  const { ackDeadlineMinutes } = (await getSettings()) ?? demoHospital.settings;
  const [systems, mappings, departments, activations] = await Promise.all([
    listSystems(),
    listMappings(),
    listDepartments(),
    listActivations(),
  ]);
  const byName = (a, b) => a.name.localeCompare(b.name);

  return {
    ackDeadlineMinutes,
    anythingRunning: activations.some(isRunning),
    systems: systems
      .map((system) => ({
        id: system.id,
        name: system.name,
        departments: mappings
          .filter((mapping) => mapping.systemId === system.id)
          .map((mapping) => departments.find((department) => department.id === mapping.departmentId))
          .filter(Boolean) // skips a mapping whose department was deleted
          .map(({ id, name, coordinator, backup }) => ({
            id,
            name,
            coordinator: contactFor(coordinator),
            backup: contactFor(backup),
          }))
          .sort(byName),
      }))
      .sort(byName),
  };
});

// Starts a drill for one system: one "waiting" acknowledgement per mapped department,
// then the drill itself as "active". payload: { systemId }. Returns { ok: true, id } or { error }.
// Known limit: the "is anything running" check reads a list, which can be a moment out of date,
// so two admins pressing Start drill at the very same moment could both start one.
resolver.define('startDrill', async ({ payload }) => {
  if (!(await isJiraAdmin())) return { error: DRILL_ADMIN_ONLY };
  const systemId = typeof payload?.systemId === 'string' ? payload.systemId : '';
  const system = systemId && (await getSystem(systemId));
  if (!system) return { error: 'This system no longer exists. Reload the page and try again.' };

  const [mappings, departments, activations] = await Promise.all([
    listMappings(),
    listDepartments(),
    listActivations(),
  ]);
  if (activations.some(isRunning)) return { error: 'One downtime at a time. Finish the current one first.' };

  // A mapping whose department was deleted is skipped, like in the pop-up
  const departmentIds = mappings
    .filter((mapping) => mapping.systemId === systemId)
    .map((mapping) => mapping.departmentId)
    .filter((departmentId) => departments.some((department) => department.id === departmentId));
  if (departmentIds.length === 0) {
    return { error: 'No departments are mapped to this system, so there is nobody to reach.' };
  }

  // The drill keeps its own copy of the deadline, so changing the setting later doesn't change its report (task #37)
  const { ackDeadlineMinutes } = (await getSettings()) ?? demoHospital.settings;

  // "saving" keeps it hidden from the board, the portal and the 5-minute check until it is complete
  const drill = { type: 'drill', systemIds: [systemId], ackDeadlineMinutes, status: 'saving' };

  // Claims the next drill number first, like planned downtimes do. If another start took it, it tries the next one.
  const usedNumbers = activations
    .filter((item) => item.id.startsWith('drill-'))
    .map((item) => Number(item.id.slice('drill-'.length)))
    .filter(Number.isInteger);
  const firstTry = Math.max(0, ...usedNumbers) + 1;
  let id = null;
  for (let tries = 0; tries < 10 && !id; tries += 1) {
    const candidate = `drill-${firstTry + tries}`;
    if (await createActivation({ id: candidate, ...drill })) id = candidate;
  }
  if (!id) throw new Error("Couldn't find a free drill number");

  try {
    // Saved over anything already under these keys: this drill number was just claimed,
    // so anything found there could only be left over
    await waitForAll(
      departmentIds.map((departmentId) => saveAcknowledgement({ activationId: id, departmentId, status: 'waiting' }))
    );
    // The deadline counts from here, when the drill really starts
    await saveActivation({ id, ...drill, startedAt: new Date().toISOString(), status: 'active' });
  } catch (error) {
    // Deletes its acknowledgements, then the drill, so nothing half-made is left behind
    try {
      await removePlan({ id, departmentIds });
    } catch (cleanupError) {
      console.error(`${id}: couldn't clean up after a failed start:`, cleanupError);
    }
    throw error;
  }
  console.log(`${id}: drill started for ${system.name}`, departmentIds);
  return { ok: true, id };
});

// Ends a running drill and starts its practice recovery, the same as a resolved incident.
// payload: { activationId }. Returns { ok: true } or { error }.
// Pressing it twice is harmless: recovery tasks are only created if they don't exist yet.
resolver.define('endDrill', async ({ payload }) => {
  if (!(await isJiraAdmin())) return { error: DRILL_ADMIN_ONLY };
  const activation = payload?.activationId && (await getActivation(payload.activationId));
  if (activation?.type !== 'drill') return { error: 'This drill no longer exists. Reload the page.' };
  if (activation.status !== 'active') return { ok: true }; // already ended, e.g. by another admin
  await startRecovery(activation);
  return { ok: true };
});

// ----- Printable offline pack (task #33) -----

// Everything the printable pack shows: the phone tree in calling order, and every saved procedure
// (mapped to a system or not), grouped by department. Anyone who can open the command board may see it,
// like getCommandBoard. Only names, roles, work extensions and procedures are sent, never account IDs.
resolver.define('getPrintablePack', async () => {
  // Same defaults as the Settings tab when nothing is saved yet
  const { timeZone } = (await getSettings()) ?? demoHospital.settings;
  const [phoneTree, procedures, departments, systems] = await Promise.all([
    getPhoneTree(),
    listProcedures(),
    listDepartments(),
    listSystems(),
  ]);

  // A department or system deleted from setup shows its ID as its name, like on the board
  const nameOf = (records, id) => records.find((record) => record.id === id)?.name ?? id;

  // Each department's procedures, under its ID
  const byDepartment = {};
  procedures.forEach((procedure) => {
    const systemName = nameOf(systems, procedure.systemId);
    byDepartment[procedure.departmentId] ??= [];
    byDepartment[procedure.departmentId].push({
      systemId: procedure.systemId,
      systemName,
      title: procedure.title || systemName,
      version: procedure.version,
      approvedBy: procedure.approvedBy,
      approvedOn: procedure.approvedOn,
      label: procedure.label,
      steps: procedure.steps,
    });
  });

  // "21 Dec 2026, 14:05 (Asia/Manila)": when the pack was loaded, on the hospital's clock
  const now = new Date().toISOString();
  const day = new Date(now).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone });

  return {
    preparedText: `${day}, ${formatClockTime(now, timeZone)} (${timeZone})`,
    // Nothing saved yet means an empty list
    phoneTree: (phoneTree ?? [])
      .map(({ order, name, role, extension }) => ({ order, name, role, extension }))
      .sort((a, b) => a.order - b.order),
    // Departments A to Z, and each department's procedures by system name
    departments: Object.entries(byDepartment)
      .map(([departmentId, departmentProcedures]) => ({
        id: departmentId,
        name: nameOf(departments, departmentId),
        procedures: departmentProcedures.sort((a, b) => a.systemName.localeCompare(b.systemName)),
      }))
      .sort((a, b) => a.name.localeCompare(b.name)),
  };
});

export const handler = resolver.getDefinitions();
