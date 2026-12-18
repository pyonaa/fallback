// Runs every 5 minutes in the background (see scheduledTrigger in manifest.yml).
// Finds departments that missed the acknowledgement deadline, marks them overdue
// and asks their backup coordinators to step in (task #29).

import api, { route } from '@forge/api';
import {
  getAcknowledgement,
  getActivation,
  getDepartment,
  getSettings,
  getSystem,
  listAcknowledgements,
  listActivations,
  markOverdue,
  updateActivationIfStatus,
} from '../storage';
import demoHospital from '../demo/demo-hospital.json';
import { startRecovery } from './incident';

// ----- The incident comment -----
// Jira comments are built from small blocks called nodes, such as a paragraph or a mention.

const textNode = (text) => ({ type: 'text', text });
const paragraph = (...nodes) => ({ type: 'paragraph', content: nodes });

// " (ext. 2102)", or nothing if the person has no extension saved
const extensionText = (person) => (person.extension ? ` (ext. ${person.extension})` : '');

// One line of the comment, about one late department
const departmentLine = ({ name, coordinator, backup }) => {
  if (!backup) {
    return paragraph(
      textNode(
        `${name}: no backup coordinator. Please call ${coordinator.name}${extensionText(coordinator)}.`
      )
    );
  }
  // Portal-only customers can't be mentioned in Jira. Their account IDs start with "qm:".
  const person = backup.accountId.startsWith('qm:')
    ? textNode(backup.name)
    : { type: 'mention', attrs: { id: backup.accountId, text: `@${backup.name}` } };
  return paragraph(
    textNode(`${name}: `),
    person,
    textNode(`${extensionText(backup)}, please acknowledge.`)
  );
};

// Adds one comment to the incident that lists every late department.
// .asApp() because no person is using the app when the check runs.
const postComment = async (incidentKey, systemNames, departments, deadlineMinutes) => {
  const count = departments.length === 1 ? '1 department' : `${departments.length} departments`;
  const headline =
    `${systemNames.join(', ')} downtime: ${count} missed ` +
    `the ${deadlineMinutes}-minute acknowledgement deadline.`;

  const response = await api.asApp().requestJira(route`/rest/api/3/issue/${incidentKey}/comment`, {
    method: 'POST',
    headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
    body: JSON.stringify({
      body: {
        type: 'doc',
        version: 1,
        content: [
          paragraph({ ...textNode(headline), marks: [{ type: 'strong' }] }),
          {
            type: 'bulletList',
            content: departments.map((department) => ({
              type: 'listItem',
              content: [departmentLine(department)],
            })),
          },
        ],
      },
      // Makes it an internal note, so portal customers don't see staff names
      properties: [{ key: 'sd.public.comment', value: { internal: true } }],
    }),
  });
  if (!response.ok) {
    throw new Error(`Couldn't comment on ${incidentKey} (status ${response.status})`);
  }
};

// ----- Escalation -----

// Marks one downtime's waiting departments as overdue, then comments on its incident
const escalate = async (activation, deadlineMinutes) => {
  const waiting = (await listAcknowledgements(activation.id)).filter(
    (acknowledgement) => acknowledgement.status === 'waiting'
  );
  if (waiting.length === 0) return;

  // Read all the names first. Once departments are marked overdue, later checks skip them,
  // so as little as possible should be able to fail between marking them and commenting.
  const systems = await Promise.all(activation.systemIds.map((systemId) => getSystem(systemId)));
  const departments = await Promise.all(
    waiting.map(({ departmentId }) => getDepartment(departmentId))
  );

  // allSettled waits for every department, even if saving one of them fails.
  // A department that fails stays "waiting", so the next check tries it again.
  const escalatedAt = new Date().toISOString();
  const results = await Promise.allSettled(
    waiting.map(async ({ departmentId }) => {
      // The list can be a moment out of date, so read the record again before changing it
      const current = await getAcknowledgement(activation.id, departmentId);
      return current?.status === 'waiting' && markOverdue(current, escalatedAt);
    })
  );
  results
    .filter((result) => result.status === 'rejected')
    .forEach((result) => console.error(`${activation.id}: couldn't mark overdue:`, result.reason));

  const late = departments.filter((department, index) => results[index].value === true);
  if (late.length === 0) return;
  console.log(`${activation.id}: marked overdue:`, late.map((department) => department.id));

  // Drills and planned downtimes have no incident to comment on
  if (!activation.incidentKey) return;
  const systemNames = systems.map((system) => system.name);
  await postComment(activation.incidentKey, systemNames, late, deadlineMinutes);
};

const escalateLateDepartments = async () => {
  // Same defaults as the Settings tab when nothing is saved yet
  const { ackDeadlineMinutes } = (await getSettings()) ?? demoHospital.settings;
  const pastDeadline = (await listActivations()).filter(
    (activation) =>
      activation.status === 'active' &&
      Date.now() >= Date.parse(activation.startedAt) + ackDeadlineMinutes * 60 * 1000
  );

  for (const activation of pastDeadline) {
    try {
      await escalate(activation, ackDeadlineMinutes);
    } catch (error) {
      // Log it and carry on, so one problem doesn't stop the other downtimes
      console.error(`${activation.id}: escalation failed:`, error);
    }
  }
};

// ----- Planned downtime (task #30) -----

// Starts every scheduled planned downtime whose start time has passed.
// Departments that acknowledged in advance stay acknowledged. The others get the normal
// deadline, counted from now, when it really started, not from the planned start time.
const startDuePlannedDowntimes = async () => {
  const due = (await listActivations()).filter(
    (activation) => activation.status === 'scheduled' && Date.now() >= Date.parse(activation.scheduledStart)
  );

  for (const listed of due) {
    try {
      // The list can be a moment out of date (it may have been cancelled), so read it again
      const activation = await getActivation(listed.id);
      if (activation?.status !== 'scheduled') continue;
      // Only one run wins if two checks, or a check and a cancel, act at the same moment
      const started = await updateActivationIfStatus(activation, 'scheduled', {
        status: 'active',
        startedAt: new Date().toISOString(),
      });
      if (started) console.log(`${activation.id}: planned downtime started`);
    } catch (error) {
      // Log it and carry on, so one problem doesn't stop the other downtimes
      console.error(`${listed.id}: couldn't start planned downtime:`, error);
    }
  }
};

// Ends every running planned downtime whose scheduled end time has passed, and starts its
// recovery, the same as a resolved incident or an ended drill. Only planned downtimes that are
// "active" are touched: never scheduled, saving or cancelling ones, drills or incidents.
// "Ended at" is when this check sees it, up to 5 minutes after the scheduled end, like the start
// (decided in task #30).
const endDuePlannedDowntimes = async () => {
  const due = (await listActivations()).filter(
    (activation) =>
      activation.type === 'planned' &&
      activation.status === 'active' &&
      Date.now() >= Date.parse(activation.scheduledEnd)
  );

  for (const listed of due) {
    // The list can be a moment out of date, so read it again
    const activation = await getActivation(listed.id);
    if (activation?.type !== 'planned' || activation.status !== 'active') continue;

    // Claims it first, like the start: if two checks run at the same moment, only one wins
    // and only that one starts recovery
    let claimed = false;
    try {
      claimed = await updateActivationIfStatus(activation, 'active', {
        status: 'recovering',
        endedAt: new Date().toISOString(),
      });
      if (!claimed) continue;
      await startRecovery(activation);
      console.log(`${activation.id}: planned downtime ended`);
    } catch (error) {
      // Log it and carry on, so one problem doesn't stop the other downtimes
      console.error(`${activation.id}: couldn't end planned downtime:`, error);
      // If recovery didn't finish, set it back to active, so the next check tries again.
      // Back-entry tasks already saved stay, and aren't made twice.
      if (claimed) {
        try {
          await updateActivationIfStatus(activation, 'recovering', { status: 'active' });
        } catch (undoError) {
          console.error(`${activation.id}: couldn't set it back to active:`, undoError);
        }
      }
    }
  }
};

// Forge allows only one 5-minute trigger per app, so planned downtime (task #30)
// also has to start and end from here.
export const handleFiveMinuteCheck = async () => {
  // Ends come before starts, so a downtime ending at 10:00 doesn't block the next one starting at 10:00.
  // Each has its own try/catch, so a problem with planned downtimes never stops the escalation below.
  try {
    await endDuePlannedDowntimes();
  } catch (error) {
    console.error("Couldn't check for planned downtimes to end:", error);
  }
  try {
    await startDuePlannedDowntimes();
  } catch (error) {
    console.error("Couldn't check for planned downtimes to start:", error);
  }
  await escalateLateDepartments();
};
