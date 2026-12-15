// Backend for the banner in the customer portal (task #32).
// Portal customers can call these actions, so they return only what the person viewing may see.
// Who that person is comes from Forge (context.accountId), never from what the page sends.

import Resolver from '@forge/resolver';
import {
  getDepartment,
  getPhoneTree,
  getRecoveryTask,
  getSettings,
  listAcknowledgements,
  listActivations,
} from '../storage';
import demoHospital from '../demo/demo-hospital.json';
import {
  acknowledgeFor,
  describeRecoveryTask,
  findProcedures,
  formatClockTime,
  joinNames,
  loadSystems,
  logRecoveryFor,
  newestShown,
} from './index';

const resolver = new Resolver();

// The viewer's role in a department, or null if they have none.
// Someone who is both coordinator and backup counts as the coordinator.
// Portal customers' account IDs start with "qm:"; they are compared like any other ID.
const roleIn = (department, accountId) => {
  if (!accountId) return null;
  if (department.coordinator?.accountId === accountId) return { role: 'coordinator', person: department.coordinator };
  if (department.backup?.accountId === accountId) return { role: 'backup', person: department.backup };
  return null;
};

// What the banner shows to the person viewing it. { activation: null } when nothing is active
// or in recovery. During recovery it holds only the viewer's own back-entry tasks (task #31).
resolver.define('getPortalBanner', async ({ context }) => {
  const activation = newestShown(await listActivations());
  if (!activation) return { activation: null };

  // Same defaults as the Settings tab when nothing is saved yet
  const { ackDeadlineMinutes, timeZone } = (await getSettings()) ?? demoHospital.settings;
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
      activation: { id: activation.id, status: activation.status },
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
        acknowledgedTime: formatTime(acknowledgement.acknowledgedAt) ?? null,
        procedures: await findProcedures(systems, department.id),
      }))
  );

  // The incident lead is the first person in the phone tree
  const lead = [...((await getPhoneTree()) ?? [])].sort((a, b) => a.order - b.order)[0];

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
    incidentLead: lead ? { name: lead.name, extension: lead.extension } : null,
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
