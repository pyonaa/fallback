import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import {
  acknowledgeDepartment,
  getAcknowledgement,
  getActivation,
  getDepartment,
  getMapping,
  getProcedure,
  getSettings,
  getSystem,
  listAcknowledgements,
  listActivations,
} from '../storage';
import demoHospital from '../demo/demo-hospital.json';
import { isJiraAdmin } from './setup';

const resolver = new Resolver();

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

// "ICU", "ICU and Ward 3B", or "Emergency, ICU and Ward 3B"
export const joinNames = (names) =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

// The downtime or drill that started most recently. Scheduled, recovering and closed ones are left out.
export const newestActive = (activations) =>
  activations
    .filter((item) => item.status === 'active')
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];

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
const countText = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// How a department acknowledged, in the board's words. Saving acknowledgements is task #28.
// shortcut: other ways (agent, in advance) show only the name, until #28 and the agent decide their wording.
const ACKNOWLEDGED_HOW = { portal: 'from phone', board: 'recorded on the board' };

const acknowledgedEventText = ({ name, acknowledgedBy, acknowledgedHow }) => {
  if (acknowledgedHow === 'portal') return `${name} acknowledged from phone (${acknowledgedBy}).`;
  if (acknowledgedHow === 'board') return `${name} acknowledged on the board for ${acknowledgedBy}.`;
  return `${name} acknowledged (${acknowledgedBy}).`;
};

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
const buildEvents = (activation, systemNames, departments) => {
  const activated = `${countText(departments.length, 'department')} activated.`;
  let startText = `Incident ${activation.incidentKey} raised for ${systemNames}. ${activated}`;
  if (activation.type === 'drill') startText = `Drill started: ${systemNames}. ${activated}`;
  // Planned downtimes come with task #30; this wording is a placeholder until then
  if (activation.type === 'planned') startText = `Planned downtime started: ${systemNames}. ${activated}`;

  const events = [{ at: activation.startedAt, text: startText }];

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

// Everything the command board shows, for the downtime or drill that started most recently.
// Scheduled (not started yet), recovering and closed ones are left out.
// Asked once when the board opens. It only decides whether Start drill and Schedule downtime show;
// the real check happens when those are built (#30, #36).
resolver.define('checkAdmin', async () => ({ isAdmin: await isJiraAdmin() }));

resolver.define('getCommandBoard', async () => {
  // Same defaults as the Settings tab when nothing is saved yet
  const { ackDeadlineMinutes, timeZone } = (await getSettings()) ?? demoHospital.settings;
  const formatTime = (isoTime) => formatClockTime(isoTime, timeZone);

  const now = Date.now();
  // Lets the board say how old its data is if a later refresh fails
  const loadedTime = formatTime(new Date(now).toISOString());

  const activations = await listActivations();
  const activation = newestActive(activations);
  if (!activation) {
    // No drill can start while a downtime is active or still in recovery.
    // A scheduled planned downtime doesn't block it (to revisit in task #30).
    const anythingRunning = activations.some((item) => ['active', 'recovering'].includes(item.status));
    return { activation: null, anythingRunning, loadedTime };
  }

  const startedAt = Date.parse(activation.startedAt);
  const deadlineAt = startedAt + ackDeadlineMinutes * 60 * 1000;

  const systems = await loadSystems(activation);
  const systemNames = joinNames(systems.map((system) => system.name));

  const acknowledgements = await listAcknowledgements(activation.id);
  const departments = await Promise.all(
    acknowledgements.map(async (acknowledgement) => {
      const { departmentId } = acknowledgement;
      const department = await getDepartment(departmentId);
      const procedures = await findProcedures(systems, departmentId);

      return {
        ...acknowledgement,
        id: departmentId,
        name: department.name,
        coordinator: department.coordinator,
        backup: department.backup ?? null,
        // The 5-minute check can run late, so a department still waiting after the deadline counts as overdue
        status:
          acknowledgement.status === 'waiting' && now >= deadlineAt ? 'overdue' : acknowledgement.status,
        acknowledgedTime: formatTime(acknowledgement.acknowledgedAt),
        acknowledgedNote: [acknowledgement.acknowledgedBy, ACKNOWLEDGED_HOW[acknowledgement.acknowledgedHow]]
          .filter(Boolean)
          .join(' · '),
        escalatedTime: formatTime(acknowledgement.escalatedAt),
        procedures,
      };
    })
  );
  departments.sort((a, b) => a.name.localeCompare(b.name));

  return {
    loadedTime,
    activation: {
      id: activation.id,
      type: activation.type,
      incidentKey: activation.incidentKey ?? null,
      systemNames,
      startedTime: formatTime(activation.startedAt),
    },
    minutesSinceStart: Math.max(0, Math.floor((now - startedAt) / 60000)),
    deadlineMinutes: ackDeadlineMinutes,
    deadlineTime: formatTime(new Date(deadlineAt).toISOString()),
    deadlinePassed: now >= deadlineAt,
    // Rounded up, so the first overdue minute reads "1 min late", never 0
    minutesLate: Math.max(1, Math.ceil((now - deadlineAt) / 60000)),
    departments,
    events: buildEvents(activation, systemNames, departments).map((event) => ({
      ...event,
      time: formatTime(event.at),
    })),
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

// Saves an acknowledgement after the checks the board and the portal share. Only the first one counts.
// whoIsAcknowledging(activation, department) gives the name to save as acknowledgedBy,
// or nothing if this person isn't allowed. how is 'board' or 'portal'.
// Returns { ok: true }, { error } (shown to the person), or
// { alreadyAcknowledged: { by, time } } when someone else was first.
export const acknowledgeFor = async ({ activationId, departmentId, accountId, how, whoIsAcknowledging }) => {
  const activation = activationId && (await getActivation(activationId));
  if (activation?.status !== 'active') return { error: 'This downtime is no longer active.' };

  const current = await getAcknowledgement(activationId, departmentId);
  if (!current) throw new Error(`${departmentId} isn't part of ${activationId}`);
  const department = await getDepartment(departmentId);
  const acknowledgedBy = await whoIsAcknowledging(activation, department);
  if (!acknowledgedBy) return { error: NOT_ALLOWED };

  const { timeZone } = (await getSettings()) ?? demoHospital.settings;
  // Tells the person who acknowledged first, and when
  const answerFor = (record) => {
    if (record?.status === 'acknowledged') {
      return {
        alreadyAcknowledged: {
          by: record.acknowledgedBy,
          time: formatClockTime(record.acknowledgedAt, timeZone),
        },
      };
    }
    if (record?.status === 'stood down') return { error: 'This department has been stood down.' };
    throw new Error(`${activationId}:${departmentId} can't be acknowledged (${record?.status})`);
  };

  // Only waiting and overdue departments can be acknowledged
  if (!['waiting', 'overdue'].includes(current.status)) return answerFor(current);

  const result = await acknowledgeDepartment(current, {
    acknowledgedAt: new Date().toISOString(),
    acknowledgedBy,
    acknowledgedHow: how,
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

export const handler = resolver.getDefinitions();