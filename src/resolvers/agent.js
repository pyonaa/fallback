// Backend for the Downtime Coach Rovo agent (task #38).
// Each function below is one "action" the agent can run in Rovo chat (see manifest.yml).
// Forge passes two things in: payload holds what the agent typed into the action's inputs,
// and context holds who is chatting (context.principal.accountId). Who someone is always comes from
// context, never from what was typed, so nobody can act for a department by naming it.
// The agent turns what these return into a chat answer. Nothing here writes clinical advice:
// procedures are passed on exactly as hospital IT saved them in setup.

import {
  getAcknowledgement,
  getActivation,
  getDepartment,
  getMapping,
  getProcedure,
  getRecoveryTask,
  getSettings,
  listAcknowledgements,
  listActivations,
  listDepartments,
  listSystems,
} from '../storage';
import demoHospital from '../demo/demo-hospital.json';
import {
  acknowledgeFor,
  describeRecoveryTask,
  formatClockTime,
  joinNames,
  loadSystems,
  logRecoveryFor,
  newestActive,
  newestShown,
} from './index';
import { roleIn } from './portal';

// ----- Small helpers -----

// The Jira account of the person chatting. Forge puts it in context.principal.accountId
// (Forge docs, "Function arguments"); context.accountId didn't work in the #38 test.
// If it is ever missing, the log shows which fields Forge did send (field names only).
const accountIdFrom = (context) => {
  const accountId = context?.principal?.accountId;
  if (!accountId) console.warn('Downtime Coach: no account ID in context. Fields:', Object.keys(context ?? {}));
  return accountId;
};

// Finds the one item whose name matches what was typed, ignoring capitals: "ward 3b" finds "Ward 3B".
// Part of a name works too ("lab" finds "Lab orders"), but only when it fits exactly one item.
// Returns the item, or null.
const findByName = (items, typed) => {
  const text = String(typed ?? '').trim().toLowerCase();
  if (!text) return null;
  const exact = items.find((item) => item.name.toLowerCase() === text || item.id === text);
  if (exact) return exact;
  const partial = items.filter((item) => item.name.toLowerCase().includes(text));
  return partial.length === 1 ? partial[0] : null;
};

// The names of a list, sorted: "Emergency, ICU and Ward 3B"
const namesOf = (items) => joinNames(items.map((item) => item.name).sort((a, b) => a.localeCompare(b)));

// The answer when a typed department or system doesn't match anything
const notFound = (kind, typed, items) => ({
  error: `There is no ${kind} called "${typed}" in Fallback. The ${kind}s are: ${namesOf(items)}.`,
});

// The same order the board uses: an active incident first, then the newest
const shownFirst = (a, b) =>
  Boolean(b.incidentKey) - Boolean(a.incidentKey) || b.startedAt.localeCompare(a.startedAt);

// What is down right now, in a few words the agent can repeat
const describeDowntime = async (activation, timeZone) => {
  if (!activation) return { nothingDown: true };
  const systems = await loadSystems(activation);
  return {
    isDrill: activation.type === 'drill', // a practice downtime, not a real one
    type: activation.type, // unplanned, planned or drill
    status: activation.status, // active or recovering
    incidentKey: activation.incidentKey ?? null,
    systems: namesOf(systems),
    startedTime: formatClockTime(activation.startedAt, timeZone),
  };
};

// Finds which department the person means, and the running downtime it belongs to.
// typed: the department they named, or empty to use the departments they coordinate or back up.
// getRecord(activationId, departmentId) reads the acknowledgement or back-entry task;
// isOpen(record) says whether it still needs doing (only used when no department was named).
// Returns { department, activation } or { error }.
const findDepartmentInDowntime = async ({ activations, accountId, typed, getRecord, isOpen, nothingLeft }) => {
  const departments = await listDepartments();
  let candidates = departments.filter((department) => roleIn(department, accountId));
  if (typed) {
    const department = findByName(departments, typed);
    if (!department) return notFound('department', typed, departments);
    candidates = [department];
  }

  const matches = [];
  for (const department of candidates) {
    for (const activation of [...activations].sort(shownFirst)) {
      const record = await getRecord(activation.id, department.id);
      if (record && (typed || isOpen(record))) {
        matches.push({ department, activation });
        break; // one downtime per department is enough
      }
    }
  }

  if (matches.length === 1) return matches[0];
  if (typed) return { error: `${candidates[0].name} isn't part of the downtime running now.` };
  if (matches.length === 0) return { error: nothingLeft };
  return {
    error: `You are the coordinator or backup of more than one department here: ${namesOf(
      matches.map((match) => match.department)
    )}. Ask which department they mean.`,
  };
};

// Only the department's own coordinator or backup may act through the agent (decided in task #38).
// The incident team uses the board instead.
const notTheirDepartment = (department) => ({
  error: `Only ${department.name}'s coordinator or backup can do this through Downtime Coach. The incident team can do it on the Fallback board.`,
});

// ----- get-procedure -----
// The approved procedure for a department when a system is down, exactly as saved in setup.
// payload: { department, system }, both optional. Without a department it uses the person's own;
// without a system it uses what is down right now. Works when nothing is down too, for preparing.
export const getProcedureAction = async (payload, context) => {
  const accountId = accountIdFrom(context);
  const { timeZone } = (await getSettings()) ?? demoHospital.settings;
  const [departments, systems, activations] = await Promise.all([
    listDepartments(),
    listSystems(),
    listActivations(),
  ]);
  const activation = newestActive(activations);
  const downtime = await describeDowntime(activation, timeZone);

  // Which systems
  let chosenSystems;
  if (payload?.system) {
    const system = findByName(systems, payload.system);
    if (!system) return notFound('system', payload.system, systems);
    chosenSystems = [system];
  } else if (activation) {
    chosenSystems = await loadSystems(activation);
  } else {
    return { downtime, error: `Nothing is down right now. Ask which system they mean: ${namesOf(systems)}.` };
  }

  // Which departments. Without a name, it's the person's own departments that depend on these systems.
  let chosenDepartments;
  if (payload?.department) {
    const department = findByName(departments, payload.department);
    if (!department) return notFound('department', payload.department, departments);
    chosenDepartments = [department];
  } else {
    const mineAffected = [];
    for (const department of departments.filter((item) => roleIn(item, accountId))) {
      const mappings = await Promise.all(chosenSystems.map((system) => getMapping(system.id, department.id)));
      if (mappings.some(Boolean)) mineAffected.push(department);
    }
    if (mineAffected.length !== 1) {
      const choices = mineAffected.length > 1 ? mineAffected : departments;
      return { downtime, error: `Ask which department they are in: ${namesOf(choices)}.` };
    }
    chosenDepartments = mineAffected;
  }

  const procedures = [];
  for (const department of chosenDepartments) {
    for (const system of chosenSystems) {
      const where = { department: department.name, system: system.name };
      if (!(await getMapping(system.id, department.id))) {
        procedures.push({ ...where, note: `${department.name} doesn't depend on ${system.name}, so it has no procedure for it.` });
        continue;
      }
      const procedure = await getProcedure(department.id, system.id);
      if (!procedure) {
        procedures.push({
          ...where,
          note: `No approved procedure is saved for ${department.name} when ${system.name} is down. Call the incident lead.`,
        });
        continue;
      }
      procedures.push({
        ...where,
        title: procedure.title || system.name,
        // "SAMPLE, NOT CLINICAL GUIDANCE" for sample procedures, or null for real ones
        label: procedure.label || null,
        version: procedure.version,
        approvedBy: procedure.approvedBy,
        approvedOn: procedure.approvedOn,
        steps: procedure.steps,
      });
    }
  }
  return { downtime, procedures };
};

// ----- acknowledge-department -----
// Acknowledges that a department has switched to paper. payload: { department } (optional
// when the person coordinates or backs up only one department that still needs to acknowledge).
// Same rules as the board and the portal: only the first acknowledgement counts.
// Planned downtimes that haven't started yet can't be acknowledged here (the board and portal can).
export const acknowledgeAction = async (payload, context) => {
  const accountId = accountIdFrom(context);
  const activations = (await listActivations()).filter((activation) => activation.status === 'active');
  if (activations.length === 0) return { error: 'Nothing is down right now, so there is nothing to acknowledge.' };

  const found = await findDepartmentInDowntime({
    activations,
    accountId,
    typed: payload?.department,
    getRecord: getAcknowledgement,
    isOpen: (acknowledgement) => ['waiting', 'overdue'].includes(acknowledgement.status),
    nothingLeft: 'None of the departments you coordinate or back up still needs to acknowledge.',
  });
  if (found.error) return found;
  const { department, activation } = found;
  if (!roleIn(department, accountId)) return notTheirDepartment(department);

  const result = await acknowledgeFor({
    activationId: activation.id,
    departmentId: department.id,
    accountId,
    how: 'agent',
    // Their own name is saved, like the portal
    whoIsAcknowledging: (_, current) => roleIn(current, accountId)?.person.name,
  });
  const isDrill = activation.type === 'drill';
  if (result.ok) {
    return { ok: true, isDrill, message: `${department.name} is acknowledged and is now on paper.` };
  }
  if (result.alreadyAcknowledged) {
    const { by, time } = result.alreadyAcknowledged;
    return { isDrill, message: `${department.name} was already acknowledged by ${by} at ${time}.` };
  }
  return { isDrill, ...result };
};

// ----- log-back-entry -----
// Logs back-entry progress as counts only, e.g. 32 of 40 forms entered. Never patient details.
// payload: { department (optional, like acknowledge), formsEntered, formsTotal }
export const logBackEntryAction = async (payload, context) => {
  const accountId = accountIdFrom(context);
  const activations = (await listActivations()).filter((activation) => activation.status === 'recovering');
  if (activations.length === 0) {
    return { error: 'No downtime is in recovery right now, so there is no back-entry to log.' };
  }

  const found = await findDepartmentInDowntime({
    activations,
    accountId,
    typed: payload?.department,
    getRecord: getRecoveryTask,
    isOpen: (task) => !task.doneAt,
    nothingLeft: 'None of the departments you coordinate or back up has back-entry left to do.',
  });
  if (found.error) return found;
  const { department, activation } = found;
  if (!roleIn(department, accountId)) return notTheirDepartment(department);

  const result = await logRecoveryFor({
    activationId: activation.id,
    departmentId: department.id,
    formsEntered: payload?.formsEntered,
    formsTotal: payload?.formsTotal,
    mayLog: (_, current) => Boolean(roleIn(current, accountId)),
  });
  if (!result.ok) return result;

  const { timeZone } = (await getSettings()) ?? demoHospital.settings;
  const task = await getRecoveryTask(activation.id, department.id);
  return {
    ok: true,
    isDrill: activation.type === 'drill',
    department: department.name,
    progress: describeRecoveryTask(task, timeZone, Date.now()).progressText,
    // True when this was the last department, so recovery is finished
    downtimeClosed: (await getActivation(activation.id))?.status === 'closed',
  };
};

// ----- list-outstanding -----
// What is still left to do in the downtime the board shows: departments that haven't acknowledged,
// or during recovery, back-entry that isn't finished. "yours" marks the person's own departments.
export const listOutstandingAction = async (payload, context) => {
  const accountId = accountIdFrom(context);
  const { ackDeadlineMinutes, timeZone } = (await getSettings()) ?? demoHospital.settings;
  const activation = newestShown(await listActivations());
  const downtime = await describeDowntime(activation, timeZone);
  if (!activation) return { downtime };

  const now = Date.now();
  // Stood-down departments no longer need paper, so they are left out
  const acknowledgements = (await listAcknowledgements(activation.id)).filter(
    (acknowledgement) => acknowledgement.status !== 'stood down'
  );
  const withDepartments = await Promise.all(
    acknowledgements.map(async (acknowledgement) => ({
      acknowledgement,
      department: await getDepartment(acknowledgement.departmentId),
    }))
  );
  // Name and work extension only, never the account ID
  const contact = (person) => (person ? { name: person.name, extension: person.extension ?? null } : null);

  if (activation.status === 'recovering') {
    const tasks = await Promise.all(
      withDepartments.map(async ({ department }) => ({
        department,
        task: await getRecoveryTask(activation.id, department.id),
      }))
    );
    const notDone = tasks.filter(({ task }) => task && !task.doneAt);
    return {
      downtime,
      backEntryNotDone: notDone.map(({ department, task }) => {
        const described = describeRecoveryTask(task, timeZone, now);
        return {
          department: department.name,
          yours: Boolean(roleIn(department, accountId)),
          progress: described.progressText,
          due: described.dueText,
          isLate: described.isLate,
          coordinator: contact(department.coordinator),
        };
      }),
      doneCount: tasks.length - notDone.length,
      totalCount: tasks.length,
    };
  }

  // The 5-minute check can run late, so still waiting after the deadline counts as overdue, like the board
  const deadlineAt = Date.parse(activation.startedAt) + ackDeadlineMinutes * 60 * 1000;
  const notAcknowledged = withDepartments.filter(({ acknowledgement }) =>
    ['waiting', 'overdue'].includes(acknowledgement.status)
  );
  return {
    downtime,
    acknowledgementDeadline: formatClockTime(new Date(deadlineAt).toISOString(), timeZone),
    notAcknowledged: notAcknowledged.map(({ acknowledgement, department }) => ({
      department: department.name,
      yours: Boolean(roleIn(department, accountId)),
      status: acknowledgement.status === 'waiting' && now >= deadlineAt ? 'overdue' : acknowledgement.status,
      coordinator: contact(department.coordinator),
      backup: contact(department.backup),
    })),
    acknowledgedCount: withDepartments.length - notAcknowledged.length,
    totalCount: withDepartments.length,
  };
};
