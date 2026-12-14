import Resolver from '@forge/resolver';
import { kvs } from '@forge/kvs';
import {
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

// Task 18 test: runs when someone presses Acknowledge in the customer portal.
// "req.context" says who pressed it. We save only their account ID, account type and the time.
resolver.define('acknowledgeTest', async (req) => {
  console.log('Task 18 context:', req.context);
  const record = {
    accountId: req.context.accountId,
    accountType: req.context.accountType,
    pressedAt: new Date().toISOString(),
  };
  // Each press gets its own key (the time in milliseconds), so presses don't overwrite each other
  await kvs.set(`ack-test-${Date.now()}`, record);
  console.log('Task 18 saved:', record);
  return record;
});

// ----- Command board (task #27) -----

// "ICU", "ICU and Ward 3B", or "Emergency, ICU and Ward 3B"
const joinNames = (names) =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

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
  // "10:52" on a 24-hour clock, in the hospital's time zone
  const formatTime = (isoTime) =>
    isoTime &&
    new Date(isoTime).toLocaleTimeString('en-GB', {
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
      timeZone,
    });

  const now = Date.now();
  // Lets the board say how old its data is if a later refresh fails
  const loadedTime = formatTime(new Date(now).toISOString());

  const activations = await listActivations();
  const activation = activations
    .filter((item) => item.status === 'active')
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0];
  if (!activation) {
    // No drill can start while a downtime is active or still in recovery.
    // A scheduled planned downtime doesn't block it (to revisit in task #30).
    const anythingRunning = activations.some((item) => ['active', 'recovering'].includes(item.status));
    return { activation: null, anythingRunning, loadedTime };
  }

  const startedAt = Date.parse(activation.startedAt);
  const deadlineAt = startedAt + ackDeadlineMinutes * 60 * 1000;

  const systems = await Promise.all(
    activation.systemIds.map(async (systemId) => (await getSystem(systemId)) ?? { id: systemId, name: systemId })
  );
  const systemNames = joinNames(systems.map((system) => system.name));

  const acknowledgements = await listAcknowledgements(activation.id);
  const departments = await Promise.all(
    acknowledgements.map(async (acknowledgement) => {
      const { departmentId } = acknowledgement;
      const department = await getDepartment(departmentId);

      // A department mapped to two affected systems sees both procedures
      const procedures = await Promise.all(
        systems.map(async (system) => {
          if (!(await getMapping(system.id, departmentId))) return null;
          const procedure = await getProcedure(departmentId, system.id);
          return procedure && { ...procedure, title: procedure.title || system.name };
        })
      );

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
        procedures: procedures.filter(Boolean),
      };
    })
  );
  departments.sort((a, b) => a.name.localeCompare(b.name));

  return {
    loadedTime,
    activation: {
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

export const handler = resolver.getDefinitions();