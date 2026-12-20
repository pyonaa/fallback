// Backend for the incident panel on Jira incidents (task #26).
// Step 2: while an incident has no downtime yet, the incident team can start one here,
// choosing the system by hand when Fallback can't match the incident's affected service.
// Step 3: once the downtime has started, everyone who can see the incident sees how it is going.
// Step 4: while it is live, the incident team can stand a department down and activate it again.
// The incident's key comes from Forge (context), never from what the page sends.

import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import {
  activateDepartmentAgain,
  getAcknowledgement,
  getActivation,
  getDepartment,
  getRecoveryTask,
  getSettings,
  getSystem,
  listAcknowledgements,
  listDepartments,
  listMappings,
  listSystems,
  saveAcknowledgement,
  saveSystem,
  standDownDepartment,
} from '../storage';
import demoHospital from '../demo/demo-hospital.json';
import { INCIDENT_TYPES, getServiceIds, startDowntime } from '../triggers/incident';
import { formatClockTime, formatDateTime, joinNames, loadSystems } from './index';
import { isJiraAdmin } from './setup';

const resolver = new Resolver();

const NOT_ALLOWED = 'Only Jira admins and people who can edit this incident can activate it.';
const RESOLVED = 'This incident is already resolved, so there is nothing to activate.';
const CHANGED = 'Something changed on this incident since the panel loaded. Check the panel again, then press Activate.';

// "No departments are mapped to Radiology images, ..." (shown when there is nobody to activate)
const noDepartmentsText = (systemNames) =>
  `No departments are mapped to ${systemNames}, so there is nothing to activate. ` +
  'Map departments to it in Fallback setup, then come back here.';

// The key of the issue the panel is open on
const issueKeyFrom = (context) => {
  const incidentKey = context.extension?.issue?.key;
  if (!incidentKey) throw new Error('Forge sent no issue key to the incident panel');
  return incidentKey;
};

// Reads the incident as it is now. expand=schema makes Jira also say what type each field is,
// which getServiceIds needs to find the "Affected services" field.
// .asUser() makes Jira answer as the person viewing, so they only see issues they're allowed to see.
const readIncident = async (incidentKey) => {
  const response = await api.asUser().requestJira(route`/rest/api/3/issue/${incidentKey}?expand=schema`);
  if (!response.ok) throw new Error(`Couldn't read ${incidentKey} from Jira (status ${response.status})`);
  return response.json();
};

const isIncident = (issue) => INCIDENT_TYPES.includes(issue.fields.issuetype.name.toLowerCase());
const isResolved = (issue) => issue.fields.status.statusCategory.key === 'done';

// Who may activate (docs/ARCHITECTURE.md, section 7): Jira admins, and the incident team,
// meaning people who can edit the incident. .asUser() makes Jira answer about the person using the panel.
const canChangeIncident = async (incidentKey) => {
  if (await isJiraAdmin()) return true;
  const response = await api
    .asUser()
    .requestJira(route`/rest/api/3/mypermissions?issueKey=${incidentKey}&permissions=EDIT_ISSUES`);
  if (!response.ok) {
    throw new Error(`Couldn't check edit permission on ${incidentKey} (status ${response.status})`);
  }
  const data = await response.json();
  return data.permissions?.EDIT_ISSUES?.havePermission === true;
};

// The systems whose Jira service ID is one of the incident's affected services. Same matching as the trigger.
const matchSystems = (systems, serviceIds) => systems.filter((system) => serviceIds.includes(system.jiraServiceId));

// Every department mapped to these systems, each listed once. Same as the trigger.
const departmentIdsFor = (mappings, systemIds) => [
  ...new Set(mappings.filter((mapping) => systemIds.includes(mapping.systemId)).map((mapping) => mapping.departmentId)),
];

// ----- The downtime, once it has started (step 3) -----

// "10:52" for today, or "12 Dec, 10:52" for another day, on the hospital's clock.
// "en-CA" writes dates as 2026-12-12, which makes two days easy to compare.
const formatWhen = (isoTime, timeZone) => {
  const dayOf = (time) => new Date(time).toLocaleDateString('en-CA', { timeZone });
  return dayOf(isoTime) === dayOf(Date.now()) ? formatClockTime(isoTime, timeZone) : formatDateTime(isoTime, timeZone);
};

// How a department acknowledged, in the panel's words
const ACKNOWLEDGED_HOW = { board: 'on the board', portal: 'from the portal', agent: 'through Downtime Coach' };

// Table order: the departments that need attention first
const STATUS_ORDER = ['overdue', 'waiting', 'acknowledged', 'stood down'];

// "22 h left to enter forms", "45 min left to enter forms", or "back-entry deadline passed"
const timeLeftText = (deadline, now) => {
  const minutesLeft = Math.ceil((Date.parse(deadline) - now) / 60000); // rounded up, so the last minute reads "1 min"
  if (minutesLeft <= 0) return 'back-entry deadline passed';
  if (minutesLeft < 60) return `${minutesLeft} min left to enter forms`;
  return `${Math.floor(minutesLeft / 60)} h left to enter forms`;
};

// Everything the panel shows once the incident has a downtime: live, recovering or closed.
// Only names are sent, never account IDs. The one exception is who stood a department down,
// which the screen shows with UI Kit's User component (it needs the account ID to look up the name).
const buildDowntimeView = async (activation) => {
  // Same defaults as the Settings tab when nothing is saved yet
  const { ackDeadlineMinutes, timeZone } = (await getSettings()) ?? demoHospital.settings;
  const when = (isoTime) => formatWhen(isoTime, timeZone);
  const now = Date.now();

  const systems = await loadSystems(activation);
  const summary = { systemNames: joinNames(systems.map((system) => system.name)), systemCount: systems.length };

  const isLive = activation.status === 'active';
  // Each department with its saved record. A department deleted since shows its ID as its name.
  // While live, each record is read again directly, because a list can be a moment out of date
  // (a department stood down a moment ago must show as stood down). One that is gone is skipped.
  const departments = (
    await Promise.all(
      (await listAcknowledgements(activation.id)).map(async (listed) => {
        const acknowledgement = isLive ? await getAcknowledgement(activation.id, listed.departmentId) : listed;
        if (!acknowledgement) return null;
        const department = await getDepartment(acknowledgement.departmentId);
        return { acknowledgement, department, name: department?.name ?? acknowledgement.departmentId };
      })
    )
  ).filter(Boolean);

  if (isLive) {
    const deadlineAt = new Date(Date.parse(activation.startedAt) + ackDeadlineMinutes * 60 * 1000).toISOString();
    const rows = departments.map(({ acknowledgement, department, name }) => {
      // The 5-minute check can run late, so a department still waiting after the deadline counts as overdue
      const status =
        acknowledgement.status === 'waiting' && now >= Date.parse(deadlineAt) ? 'overdue' : acknowledgement.status;
      const backup = department?.backup;
      let whoAndWhen = 'No longer affected'; // stood down, when no stand-down time was saved
      // "Stood down at 10:50 by", shown in grey with the person's name after it, when the time was saved
      let stoodDownText = null;
      let stoodDownByAccountId = null;
      if (status === 'stood down' && acknowledgement.stoodDownAt) {
        stoodDownByAccountId = acknowledgement.stoodDownByAccountId ?? null;
        stoodDownText = `Stood down at ${when(acknowledgement.stoodDownAt)}${stoodDownByAccountId ? ' by' : ''}`;
      }
      if (status === 'acknowledged') {
        const who = [acknowledgement.acknowledgedBy, ACKNOWLEDGED_HOW[acknowledgement.acknowledgedHow]];
        whoAndWhen = `${when(acknowledgement.acknowledgedAt)} · ${who.filter(Boolean).join(', ')}`;
      } else if (status === 'overdue' && !backup) {
        whoAndWhen = 'No backup to ask';
      } else if (status === 'overdue' && acknowledgement.escalatedAt) {
        whoAndWhen = `Backup ${backup.name} asked at ${when(acknowledgement.escalatedAt)}`;
      } else if (status === 'overdue') {
        whoAndWhen = 'Backup will be asked at the next 5-minute check';
      } else if (status === 'waiting') {
        // A deleted department has no coordinator to name
        const dueTime = when(deadlineAt);
        whoAndWhen = department?.coordinator ? `${department.coordinator.name} · due at ${dueTime}` : `Due at ${dueTime}`;
      }
      return { id: acknowledgement.departmentId, name, status, whoAndWhen, stoodDownText, stoodDownByAccountId };
    });
    rows.sort((a, b) => STATUS_ORDER.indexOf(a.status) - STATUS_ORDER.indexOf(b.status) || a.name.localeCompare(b.name));

    return {
      state: 'live',
      ...summary,
      // Only decides whether Stand down and Activate again show; the backend checks again on each press
      canChange: await canChangeIncident(activation.id),
      onPaperCount: rows.filter((row) => row.status !== 'stood down').length,
      isPicked: Boolean(activation.systemPickedByAccountId), // only whether a person chose it, never who
      startedTime: when(activation.startedAt),
      deadlineTime: when(deadlineAt),
      departments: rows,
    };
  }

  // Back-entry tasks. Read one by one, like the board, because a direct read is always current.
  // Stood-down departments have no task.
  const withTasks = (
    await Promise.all(
      departments
        .filter(({ acknowledgement }) => acknowledgement.status !== 'stood down')
        .map(async (item) => {
          const task = await getRecoveryTask(activation.id, item.acknowledgement.departmentId);
          return task && { ...item, task };
        })
    )
  ).filter(Boolean);

  if (activation.status === 'recovering') {
    // Every task gets the same deadline when recovery starts
    const deadline = withTasks[0]?.task.deadline;
    return {
      state: 'recovering',
      ...summary,
      endedTime: when(activation.endedAt),
      timeLeftText: deadline ? timeLeftText(deadline, now) : null,
      tasks: withTasks
        .map(({ acknowledgement, name, task }) => ({
          id: acknowledgement.departmentId,
          name,
          formsEntered: task.formsEntered,
          formsTotal: task.formsTotal,
          doneTime: task.doneAt ? when(task.doneAt) : null,
          neverAcknowledged: !acknowledgement.acknowledgedAt,
        }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  // Closed. No closing time is saved, so it is the last department's "done at".
  // With every department stood down there are no tasks, and it closed when the incident was resolved.
  // Saved times are ISO text (like "2026-12-14T02:52:00.000Z"), which sorts correctly as text.
  const lastDoneAt = withTasks
    .map(({ task }) => task.doneAt)
    .filter(Boolean)
    .sort()
    .at(-1);
  return {
    state: 'closed',
    ...summary,
    closedTime: when(lastDoneAt ?? activation.endedAt),
    finishedCount: withTasks.length, // 0 when every department was stood down
  };
};

// What the panel shows. state is one of:
// - 'notIncident': not an incident (the display condition normally hides the panel already)
// - 'live', 'recovering' or 'closed': this incident has a downtime (see buildDowntimeView)
// - 'resolved': resolved without a downtime, so nothing to activate
// - 'matched': a service matches a system, but Jira's event hasn't started the downtime yet
// - 'unmatched': no service matches, so the incident team chooses the system
// Only names are sent, never account IDs.
resolver.define('getPanel', async ({ context }) => {
  const incidentKey = issueKeyFrom(context);
  const issue = await readIncident(incidentKey);
  if (!isIncident(issue)) return { state: 'notIncident' };

  // Everyone who can see the incident sees its downtime, not only the incident team
  const activation = await getActivation(incidentKey);
  if (activation) return buildDowntimeView(activation);
  if (isResolved(issue)) return { state: 'resolved' };

  const serviceIds = getServiceIds(issue);
  const [systems, mappings, departments, canActivate] = await Promise.all([
    listSystems(),
    listMappings(),
    listDepartments(),
    canChangeIncident(incidentKey),
  ]);

  // How many departments these systems reach, and their names: "Emergency, ICU and Ward 3B".
  // A mapping whose department was deleted shows the department's ID.
  const reach = (systemIds) => {
    const departmentIds = departmentIdsFor(mappings, systemIds);
    const names = departmentIds.map((id) => departments.find((department) => department.id === id)?.name ?? id);
    return { departmentCount: departmentIds.length, departmentNames: joinNames(names.sort()) };
  };

  const matched = matchSystems(systems, serviceIds);
  if (matched.length > 0) {
    const systemNames = joinNames(matched.map((system) => system.name));
    return {
      state: 'matched',
      canActivate,
      systemNames,
      systemCount: matched.length,
      noDepartmentsText: noDepartmentsText(systemNames),
      ...reach(matched.map((system) => system.id)),
    };
  }

  return {
    state: 'unmatched',
    canActivate,
    serviceCount: serviceIds.length,
    // Only the incident team gets the form, so only they need the list of systems
    systems: canActivate
      ? systems
          .map((system) => ({
            id: system.id,
            name: system.name,
            // Nothing matched, so a saved service ID here always belongs to another service
            isLinked: Boolean(system.jiraServiceId),
            noDepartmentsText: noDepartmentsText(system.name),
            ...reach([system.id]),
          }))
          .sort((a, b) => a.name.localeCompare(b.name))
      : [],
  };
});

// Links the incident's one service to the chosen system, so next time the trigger matches it by itself.
// Runs only after the downtime has started, so a problem here never stops the activation.
// Returns null when it worked, or the message to show when it didn't.
const rememberService = async (system, serviceIds) => {
  const notRemembered = `The downtime started, but the service wasn't remembered for ${system.name}.`;
  if (serviceIds.length !== 1) return `${notRemembered} This incident doesn't list exactly one service.`;
  if (system.jiraServiceId) {
    return `${notRemembered} ${system.name} is already linked to another service. Change it in Fallback setup.`;
  }
  try {
    await saveSystem({ ...system, jiraServiceId: serviceIds[0] });
    return null;
  } catch (error) {
    console.error(`Couldn't remember the service for ${system.id}:`, error);
    return `${notRemembered} Link it in Fallback setup.`;
  }
};

// Starts the incident's downtime. payload: { systemId, remember }
// systemId is only sent when a person chose the system ('unmatched'); for "Activate now" ('matched')
// the systems come from the incident's affected services, like the trigger.
// Returns { ok: true, systemNames, systemCount, departmentCount, rememberProblem }, { alreadyStarted: true },
// or { error } (shown on the panel in red, or in blue with isInformation: true).
resolver.define('activate', async ({ payload, context }) => {
  const incidentKey = issueKeyFrom(context);
  if (!(await canChangeIncident(incidentKey))) return { error: NOT_ALLOWED };

  // Read again, because things can change after the panel loaded
  const issue = await readIncident(incidentKey);
  if (!isIncident(issue)) return { error: 'Fallback only works on incidents.' };
  if (await getActivation(incidentKey)) return { alreadyStarted: true };
  if (isResolved(issue)) return { error: RESOLVED };

  const serviceIds = getServiceIds(issue);
  const matched = matchSystems(await listSystems(), serviceIds);
  const pickedId = typeof payload?.systemId === 'string' ? payload.systemId : null;
  // A service now matches though a system was chosen by hand, or the match is gone since "Activate now" showed
  if ((matched.length > 0) === Boolean(pickedId)) return { error: CHANGED };

  const picked = pickedId && (await getSystem(pickedId));
  if (pickedId && !picked) return { error: 'That system no longer exists. Choose another one.' };
  const systems = picked ? [picked] : matched;
  const systemIds = systems.map((system) => system.id);
  const departmentIds = departmentIdsFor(await listMappings(), systemIds);
  if (departmentIds.length === 0) {
    // Nothing went wrong, so isInformation makes the panel show this in blue, not red
    return { error: noDepartmentsText(joinNames(systems.map((system) => system.name))), isInformation: true };
  }

  // Who chose the system is saved only when a person chose it by hand
  const started = await startDowntime(
    incidentKey,
    systemIds,
    departmentIds,
    picked ? { systemPickedByAccountId: context.accountId } : {}
  );
  if (!started) return { alreadyStarted: true };

  // Sent back for "Lab orders is down. 4 departments were activated." A reload could miss
  // departments saved a moment ago, because a list can be a moment out of date.
  const summary = {
    systemNames: joinNames(systems.map((system) => system.name)),
    systemCount: systems.length,
    departmentCount: departmentIds.length,
  };
  if (!picked || payload?.remember !== true) return { ok: true, ...summary, rememberProblem: null };
  return { ok: true, ...summary, rememberProblem: await rememberService(picked, serviceIds) };
});

// ----- Stand down and Activate again (step 4) -----

const NOT_ALLOWED_TO_CHANGE = 'Only Jira admins and people who can edit this incident can stand departments down.';
const NOT_LIVE = 'This downtime is no longer live, so departments can no longer be stood down or activated again.';
const NOT_PART = "That department isn't part of this downtime.";

// The checks Stand down and Activate again share. Returns { activation, current }, where current is
// the department's record read directly, or { error } (shown on the panel).
const loadForChange = async (context, departmentId) => {
  const incidentKey = issueKeyFrom(context);
  if (!(await canChangeIncident(incidentKey))) return { error: NOT_ALLOWED_TO_CHANGE };
  const activation = await getActivation(incidentKey);
  if (activation?.status !== 'active') return { error: NOT_LIVE };
  const current = typeof departmentId === 'string' && departmentId && (await getAcknowledgement(incidentKey, departmentId));
  if (!current) return { error: NOT_PART };
  return { activation, current };
};

// Stands a department down: it no longer needs to work on paper. payload: { departmentId }
// Returns { ok: true } or { error }. Pressing twice is harmless: the first stand-down is kept.
resolver.define('standDown', async ({ payload, context }) => {
  const loaded = await loadForChange(context, payload?.departmentId);
  if (loaded.error) return loaded;
  const { current } = loaded;
  if (current.status === 'stood down') return { ok: true }; // already stood down
  if (!['waiting', 'overdue', 'acknowledged'].includes(current.status)) {
    return { error: "This department can't be stood down." };
  }

  const result = await standDownDepartment(current, {
    stoodDownAt: new Date().toISOString(),
    stoodDownByAccountId: context.accountId,
  });
  // Not saved means someone stood it down at the same moment (fine), or the record is gone
  if (!result.saved && !result.previous) return { error: NOT_PART };
  return { ok: true };
});

// Brings a stood-down department back into the downtime, as it was before: acknowledged, overdue
// or waiting. Its original deadline still counts. payload: { departmentId }
// Returns { ok: true } or { error }. Pressing twice is harmless.
resolver.define('activateAgain', async ({ payload, context }) => {
  const loaded = await loadForChange(context, payload?.departmentId);
  if (loaded.error) return loaded;
  const { activation, current } = loaded;
  if (current.status !== 'stood down') return { ok: true }; // already back in the downtime

  const result = await activateDepartmentAgain(current);
  // Not saved means someone activated it again at the same moment (fine), or the record is gone
  if (!result.saved) return result.previous ? { ok: true } : { error: NOT_PART };

  // Read the downtime again. If the incident was resolved in the meantime, recovery has started
  // without this department: it would have no back-entry task and the downtime could never close.
  // So the stood-down record is put back. Nothing else can change it now, because the downtime isn't live.
  const now = await getActivation(activation.id);
  if (now?.status !== 'active') {
    await saveAcknowledgement(result.previous);
    return { error: 'The incident was resolved just now, so this department stays stood down.' };
  }
  return { ok: true };
});

export const handler = resolver.getDefinitions();
