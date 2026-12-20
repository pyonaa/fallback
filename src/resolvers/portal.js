// Backend for the banner in the customer portal (task #32).
// Portal customers can call these actions, so they return only what the person viewing may see.
// Who that person is comes from Forge (context.accountId), never from what the page sends.

import Resolver from '@forge/resolver';
import {
  getAcknowledgement,
  getDepartment,
  getPhoneTree,
  getRecoveryTask,
  getSettings,
  listAcknowledgements,
  listActivations,
  listDepartments,
} from '../storage';
import demoHospital from '../demo/demo-hospital.json';
import {
  acknowledgeFor,
  describeRecoveryTask,
  findProcedures,
  formatClockTime,
  formatDateTime,
  formatShortDate,
  formatTimeRange,
  joinNames,
  loadSystems,
  logRecoveryFor,
  newestShown,
} from './index';

const resolver = new Resolver();

// The viewer's role in a department, or null if they have none.
// Someone who is both coordinator and backup counts as the coordinator.
// Portal customers' account IDs start with "qm:"; they are compared like any other ID.
// Downtime Coach (src/resolvers/agent.js) uses this too.
export const roleIn =(department, accountId) => {
  if (!accountId) return null;
  if (department.coordinator?.accountId === accountId) return { role: 'coordinator', person: department.coordinator };
  if (department.backup?.accountId === accountId) return { role: 'backup', person: department.backup };
  return null;
};

// The incident lead is the first person in the phone tree
const findIncidentLead = async () => {
  const lead = [...((await getPhoneTree()) ?? [])].sort((a, b) => a.order - b.order)[0];
  return lead ? { name: lead.name, extension: lead.extension } : null;
};

// The card for a scheduled planned downtime, before it starts (task #30).
// Only for a coordinator or backup of one of its departments. With more than one, only the soonest,
// even if they already acknowledged it. Everyone else gets { activation: null }, so nothing shows.
// It sends only the viewer's own departments: no other department's name, and not who scheduled it.
const getPlannedBanner = async (activations, accountId, timeZone) => {
  if (!accountId) return { activation: null };
  // "saving" and "cancelling" ones are never shown
  const scheduled = activations
    .filter((item) => item.type === 'planned' && item.status === 'scheduled')
    .sort((a, b) => a.scheduledStart.localeCompare(b.scheduledStart));
  if (scheduled.length === 0) return { activation: null };

  const myDepartmentRecords = (await listDepartments()).filter((department) => roleIn(department, accountId));
  const plan = scheduled.find((item) =>
    myDepartmentRecords.some((department) => item.departmentIds.includes(department.id))
  );
  if (!plan) return { activation: null };

  const systems = await loadSystems(plan);
  const systemNames = joinNames(systems.map((system) => system.name));
  const myDepartments = await Promise.all(
    myDepartmentRecords
      .filter((department) => plan.departmentIds.includes(department.id))
      .map(async (department) => {
        // A direct read, because a list can be a moment out of date
        const acknowledgement = await getAcknowledgement(plan.id, department.id);
        // Missing only while a cancel is deleting them, so this department is left out
        if (!acknowledgement) return null;
        return {
          id: department.id,
          name: department.name,
          role: roleIn(department, accountId).role,
          coordinator: { name: department.coordinator.name, extension: department.coordinator.extension },
          backup: department.backup ? { name: department.backup.name, extension: department.backup.extension } : null,
          status: acknowledgement.status, // "waiting" or "acknowledged"
          acknowledgedBy: acknowledgement.acknowledgedBy ?? null,
          advanceFrom: acknowledgement.advanceFrom ?? null,
          // "15 Dec, 20:44"
          acknowledgedTime: acknowledgement.acknowledgedAt ? formatDateTime(acknowledgement.acknowledgedAt, timeZone) : null,
          procedures: await findProcedures(systems, department.id),
        };
      })
  );

  const shownDepartments = myDepartments.filter(Boolean).sort((a, b) => a.name.localeCompare(b.name));
  // All of them being deleted means it is being cancelled, so show nothing
  if (shownDepartments.length === 0) return { activation: null };

  return {
    activation: {
      id: plan.id,
      type: plan.type,
      status: plan.status,
      name: plan.name,
      // Shown before the time only when the name was typed, because the automatic name already says it
      showSystemNames: plan.name !== `${systemNames} planned downtime`,
      systemNames,
      systemCount: systems.length,
      whenText: formatTimeRange(plan.scheduledStart, plan.scheduledEnd, timeZone),
      startTime: formatClockTime(plan.scheduledStart, timeZone),
      startDay: formatShortDate(plan.scheduledStart, timeZone),
      // Rounded up, so the last minute reads "1 min". 0 or less: the 5-minute check starts it any minute.
      minutesUntilStart: Math.ceil((Date.parse(plan.scheduledStart) - Date.now()) / 60000),
    },
    myDepartments: shownDepartments,
    incidentLead: await findIncidentLead(),
  };
};

// What the banner shows to the person viewing it. { activation: null } when nothing is active
// or in recovery. During recovery it holds only the viewer's own back-entry tasks (task #31).
// When nothing is active or in recovery, it can hold a scheduled planned downtime (see getPlannedBanner).
resolver.define('getPortalBanner', async ({ context }) => {
  const activations = await listActivations();
  const activation = newestShown(activations);

  // Same defaults as the Settings tab when nothing is saved yet
  const { ackDeadlineMinutes, timeZone } = (await getSettings()) ?? demoHospital.settings;
  if (!activation) return getPlannedBanner(activations, context.accountId, timeZone);

  const formatTime = (isoTime) => formatClockTime(isoTime, timeZone);
  const now = Date.now();
  const deadlineAt = Date.parse(activation.startedAt) + ackDeadlineMinutes * 60 * 1000;

  const systems = await loadSystems(activation);
  const acknowledgements = await listAcknowledgements(activation.id);
  // Stood-down departments aren't counted, listed or shown as "your department"
  const departments = (
    await Promise.all(
      acknowledgements
        .filter((acknowledgement) => acknowledgement.status !== 'stood down')
        .map(async (acknowledgement) => ({
          acknowledgement,
          department: await getDepartment(acknowledgement.departmentId),
        }))
    )
  ).sort((a, b) => a.department.name.localeCompare(b.department.name));

  // During recovery: only the back-entry tasks of departments this person coordinates or backs up
  if (activation.status === 'recovering') {
    const recoveryTasks = await Promise.all(
      departments
        .filter(({ department }) => roleIn(department, context.accountId))
        .map(async ({ department }) => {
          const task = await getRecoveryTask(activation.id, department.id);
          return task && { id: department.id, name: department.name, ...describeRecoveryTask(task, timeZone, now) };
        })
    );
    return {
      // type lets the portal show the DRILL badge after a drill
      activation: { id: activation.id, type: activation.type, status: activation.status },
      recoveryTasks: recoveryTasks.filter(Boolean),
    };
  }

  // Only the departments this person coordinates or backs up, with only what they need
  const myDepartments = await Promise.all(
    departments
      .filter(({ department }) => roleIn(department, context.accountId))
      .map(async ({ acknowledgement, department }) => ({
        id: department.id,
        name: department.name,
        role: roleIn(department, context.accountId).role,
        // The backup's overdue message names the coordinator
        coordinator: { name: department.coordinator.name, extension: department.coordinator.extension },
        // The card shows the backup, or "None set up"
        backup: department.backup ? { name: department.backup.name, extension: department.backup.extension } : null,
        // When the 5-minute check asked the backup, or null if it hasn't yet
        escalatedTime: formatTime(acknowledgement.escalatedAt) ?? null,
        // The 5-minute check can run late, so still waiting after the deadline counts as overdue
        status:
          acknowledgement.status === 'waiting' && now >= deadlineAt ? 'overdue' : acknowledgement.status,
        acknowledgedBy: acknowledgement.acknowledgedBy ?? null,
        acknowledgedHow: acknowledgement.acknowledgedHow ?? null,
        // "On paper since": a planned downtime's advance acknowledgement only goes on paper
        // when the downtime really starts, so it shows the start time
        acknowledgedTime:
          formatTime(
            acknowledgement.acknowledgedHow === 'advance' ? activation.startedAt : acknowledgement.acknowledgedAt
          ) ?? null,
        // When it was acknowledged in advance: "12 Dec, 18:20"
        advanceTime:
          acknowledgement.acknowledgedHow === 'advance'
            ? formatDateTime(acknowledgement.acknowledgedAt, timeZone)
            : null,
        procedures: await findProcedures(systems, department.id),
      }))
  );

  return {
    activation: {
      id: activation.id,
      type: activation.type,
      incidentKey: activation.incidentKey ?? null,
      startedTime: formatTime(activation.startedAt),
      systemNames: joinNames(systems.map((system) => system.name)),
      systemCount: systems.length,
    },
    departmentCount: departments.length,
    departmentNames: joinNames(departments.map(({ department }) => department.name)),
    myDepartments,
    incidentLead: await findIncidentLead(),
    deadlineTime: formatTime(new Date(deadlineAt).toISOString()),
    // Both rounded up, so they never read 0
    minutesLeft: Math.max(1, Math.ceil((deadlineAt - now) / 60000)),
    minutesLate: Math.max(1, Math.ceil((now - deadlineAt) / 60000)),
  };
});

// Acknowledges from a coordinator's or backup's phone. payload: { activationId, departmentId }
// Same checks and answers as the board's acknowledge, but only the department's own
// coordinator or backup may do it here, and their own name is saved.
resolver.define('acknowledgeFromPortal', ({ payload, context }) =>
  acknowledgeFor({
    activationId: payload?.activationId,
    departmentId: payload?.departmentId,
    accountId: context.accountId,
    how: 'portal',
    whoIsAcknowledging: (activation, department) => roleIn(department, context.accountId)?.person.name,
  })
);

// Logs back-entry counts from a coordinator's or backup's phone (task #31).
// payload: { activationId, departmentId, formsEntered, formsTotal }
// Same checks as the board's logRecovery, but only the department's own coordinator or backup may do it here.
resolver.define('logRecoveryFromPortal', ({ payload, context }) =>
  logRecoveryFor({
    activationId: payload?.activationId,
    departmentId: payload?.departmentId,
    formsEntered: payload?.formsEntered,
    formsTotal: payload?.formsTotal,
    mayLog: (activation, department) => Boolean(roleIn(department, context.accountId)),
  })
);

export const handler = resolver.getDefinitions();
