// Backend for the setup screens (task #23).
// Only Jira admins may change setup (docs/ARCHITECTURE.md, section 7),
// so every action here checks that first. Hiding a button on screen is not enough.

import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import {
  deleteAllRecords,
  getDepartment,
  getMapping,
  getPhoneTree,
  getProcedure,
  getSettings,
  getSystem,
  listDepartments,
  listMappings,
  listProcedures,
  listSystems,
  saveDepartment,
  saveMapping,
  savePhoneTree,
  saveProcedure,
  saveSettings,
  saveSystem,
} from '../storage';
import { makeId } from '../storage/makeId';
import { loadDemoHospital } from '../demo';
import demoHospital from '../demo/demo-hospital.json';

const resolver = new Resolver();

// Asks Jira whether the person using the page has the "Administer Jira" permission.
// .asUser() makes Jira answer about that person, not about the app.
export const isJiraAdmin = async () => {
  const response = await api
    .asUser()
    .requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
  if (!response.ok) {
    // For example a missing scope (permission) in manifest.yml shows up here
    throw new Error(`Couldn't check Jira admin permission (status ${response.status})`);
  }
  const data = await response.json();
  return data.permissions?.ADMINISTER?.havePermission === true;
};

// Lets the setup page ask whether the current person is a Jira admin
resolver.define('checkAdmin', async () => ({ isAdmin: await isJiraAdmin() }));

// Wraps an action so it only runs for Jira admins. Anyone else gets an error message back.
// Problems the person can fix (like an empty name) come back as { error }, so the page can show them.
const adminOnly = (action) => async (request) => {
  if (!(await isJiraAdmin())) return { error: 'Only Jira admins can change Fallback setup.' };
  return action(request);
};

// Same message for an empty name and a name with no letters or numbers (like "!!!")
const NAME_ERROR = 'Please enter a name with at least one letter or number.';

// ----- Systems -----

resolver.define(
  'listSystems',
  adminOnly(async () => ({ systems: await listSystems() }))
);

// Adds a new system, or updates one when payload.id is given.
// payload: { id (only when editing), name, jiraServiceId (optional) }
resolver.define(
  'saveSystem',
  adminOnly(async ({ payload }) => {
    const name = String(payload.name ?? '').trim();
    const jiraServiceId = String(payload.jiraServiceId ?? '').trim();
    if (!name) return { error: NAME_ERROR };

    // Editing: keep the old ID even if the name changed, so links to it still work
    if (payload.id) {
      const existing = await getSystem(payload.id);
      if (!existing) return { error: 'That system no longer exists. Please reload the page.' };
      await saveSystem({ ...existing, name, jiraServiceId });
      return { ok: true };
    }

    // New system: build its ID from the name (docs/ARCHITECTURE.md, section 2)
    const id = await makeId(name, getSystem);
    if (!id) return { error: NAME_ERROR };
    await saveSystem({ id, name, jiraServiceId });
    return { ok: true };
  })
);

// ----- Departments -----

resolver.define(
  'listDepartments',
  adminOnly(async () => ({ departments: await listDepartments() }))
);

// Removes spaces at the start and end, and turns a missing value into ''
const cleanText = (value) => String(value ?? '').trim();

// Works out one person from the form. A person is either chosen in the user picker
// (accountId + name) or typed in by hand (typedAccountId + typedName), for portal-only
// customers the picker can't find. Not both.
// Gives back { person: { accountId, name, extension } }, { person: null } if nobody
// was given, or { error } if something is missing or both ways were used.
const readPerson = (personForm, label) => {
  const picked = { accountId: cleanText(personForm?.accountId), name: cleanText(personForm?.name) };
  const typedAccountId = cleanText(personForm?.typedAccountId);
  const typedName = cleanText(personForm?.typedName);
  const extension = cleanText(personForm?.extension);

  if (picked.accountId && (typedAccountId || typedName)) {
    return { error: 'Choose a person or type an account ID, not both.' };
  }
  if (typedAccountId && !typedName) return { error: `Please type the ${label}'s display name.` };
  if (typedName && !typedAccountId) return { error: `Please type the ${label}'s account ID.` };

  const chosen = picked.accountId ? picked : { accountId: typedAccountId, name: typedName };
  if (!chosen.accountId) {
    // Don't quietly drop an extension that has no person to belong to
    if (extension) return { error: `Please choose a ${label}, or clear the ${label}'s extension.` };
    return { person: null };
  }
  return { person: { ...chosen, extension } };
};

// Adds a new department, or updates one when payload.id is given.
// payload: { id (only when editing), name, coordinator, backup }
// The coordinator is required. The backup is optional and saved as null when not given.
resolver.define(
  'saveDepartment',
  adminOnly(async ({ payload }) => {
    const name = String(payload.name ?? '').trim();
    if (!name) return { error: NAME_ERROR };
    const coordinator = readPerson(payload.coordinator, 'coordinator');
    if (coordinator.error) return { error: coordinator.error };
    if (!coordinator.person) {
      return { error: 'Please choose a coordinator, or type their account ID and display name.' };
    }
    const backup = readPerson(payload.backup, 'backup coordinator');
    if (backup.error) return { error: backup.error };
    const fields = { name, coordinator: coordinator.person, backup: backup.person };

    // Editing: keep the old ID even if the name changed, so links to it still work
    if (payload.id) {
      const existing = await getDepartment(payload.id);
      if (!existing) return { error: 'That department no longer exists. Please reload the page.' };
      await saveDepartment({ ...existing, ...fields });
      return { ok: true };
    }

    // New department: build its ID from the name (docs/ARCHITECTURE.md, section 2)
    const id = await makeId(name, getDepartment);
    if (!id) return { error: NAME_ERROR };
    await saveDepartment({ id, ...fields });
    return { ok: true };
  })
);

// ----- Procedures -----

// The label every sample procedure must carry (CLAUDE.md, project rules)
const SAMPLE_LABEL = 'SAMPLE, NOT CLINICAL GUIDANCE';

resolver.define(
  'listProcedures',
  adminOnly(async () => ({ procedures: await listProcedures() }))
);

// Adds a new procedure, or updates one when payload.isEdit is true.
// There is one procedure per department-and-system pair, because its key is
// proc:<departmentId>:<systemId>. So a pair can't be changed while editing.
// payload: { isEdit, departmentId, systemId, title (optional), steps (one per line),
//            version, approvedBy, approvedOn ("YYYY-MM-DD"), isSample }
resolver.define(
  'saveProcedure',
  adminOnly(async ({ payload }) => {
    const departmentId = cleanText(payload.departmentId);
    const systemId = cleanText(payload.systemId);
    // One step per line; blank lines are left out
    const steps = String(payload.steps ?? '')
      .split('\n')
      .map((step) => step.trim())
      .filter((step) => step !== '');
    const version = cleanText(payload.version);
    const approvedBy = cleanText(payload.approvedBy);
    const approvedOn = cleanText(payload.approvedOn);

    if (!departmentId) return { error: 'Please choose a department.' };
    if (!systemId) return { error: 'Please choose a system.' };
    if (steps.length === 0) return { error: 'Please enter at least one step.' };
    if (!version) return { error: 'Please enter the version.' };
    if (!approvedBy) return { error: 'Please enter who approved this procedure.' };
    // The approval date is needed by Close the Gaps (#53) to spot outdated procedures
    if (!/^\d{4}-\d{2}-\d{2}$/.test(approvedOn)) {
      return { error: 'Please choose the approval date from the calendar.' };
    }
    // Only save procedures for a department and system that really exist
    const department = await getDepartment(departmentId);
    if (!department) return { error: 'That department no longer exists.' };
    const system = await getSystem(systemId);
    if (!system) return { error: 'That system no longer exists.' };

    const existing = await getProcedure(departmentId, systemId);
    if (payload.isEdit && !existing) {
      return { error: 'That procedure no longer exists. Please reload the page.' };
    }
    if (!payload.isEdit && existing) {
      return {
        error: 'This department already has a procedure for this system. Edit that one instead.',
      };
    }

    await saveProcedure({
      ...existing,
      departmentId,
      systemId,
      // An empty title becomes e.g. "Emergency: Lab orders downtime"
      title: cleanText(payload.title) || `${department.name}: ${system.name} downtime`,
      steps,
      version,
      approvedBy,
      approvedOn,
      label: payload.isSample ? SAMPLE_LABEL : '',
    });
    return { ok: true };
  })
);

// ----- Mappings -----

resolver.define(
  'listMappings',
  adminOnly(async () => ({ mappings: await listMappings() }))
);

// Says that a department depends on a system: when that system is down, the department
// follows the procedure already saved for that pair (proc:<departmentId>:<systemId>).
// payload: { systemId, departmentId }
resolver.define(
  'saveMapping',
  adminOnly(async ({ payload }) => {
    const systemId = cleanText(payload.systemId);
    const departmentId = cleanText(payload.departmentId);
    if (!systemId) return { error: 'Please choose a system.' };
    if (!departmentId) return { error: 'Please choose a department.' };

    // A procedure can only be saved for a real department and system, so this also checks those
    if (!(await getProcedure(departmentId, systemId))) {
      return { error: 'Add a procedure for this department and system first.' };
    }
    if (await getMapping(systemId, departmentId)) {
      return { error: 'This department is already mapped to this system.' };
    }

    await saveMapping({ systemId, departmentId });
    return { ok: true };
  })
);

// ----- Settings -----

// Every time zone name the server knows, such as "Asia/Manila".
// The screen's dropdown uses this list too, so it only offers names that can be saved.
const TIME_ZONES = Intl.supportedValuesOf('timeZone');

// Gives back the saved settings, or the sample hospital's defaults if nothing is saved yet
// (10 minutes, 24 hours, 12 months, Asia/Manila), plus the list of time zones.
resolver.define(
  'getSettings',
  adminOnly(async () => ({
    settings: (await getSettings()) ?? demoHospital.settings,
    timeZones: TIME_ZONES,
  }))
);

// Gives back every Jira project the admin can see, each with the issue types it can use,
// so the screen can offer them in dropdowns for improvement tasks (Close the Gaps).
// .asUser() because an admin opened the screen. Needs the read:jira-work scope.
resolver.define(
  'listJiraProjects',
  adminOnly(async () => {
    const projects = [];
    let startAt = 0;
    let isLast = false;
    // Jira sends at most 100 projects at a time, so keep asking until it says that was the last
    while (!isLast) {
      const response = await api
        .asUser()
        .requestJira(
          route`/rest/api/3/project/search?expand=issueTypes&maxResults=100&startAt=${startAt}`
        );
      if (!response.ok) {
        return { error: `Couldn't load Jira projects (status ${response.status}).` };
      }
      const page = await response.json();
      for (const project of page.values) {
        projects.push({
          id: project.id,
          name: `${project.name} (${project.key})`,
          // Sub-tasks are left out: a sub-task can only be made inside another task
          issueTypes: (project.issueTypes ?? [])
            .filter((issueType) => !issueType.subtask)
            .map((issueType) => ({ id: issueType.id, name: issueType.name })),
        });
      }
      startAt += page.values.length;
      isLast = page.isLast || page.values.length === 0;
    }
    return { projects };
  })
);

// Gives back a whole number of at least 1, or null if the value isn't one (like "", "0" or "2.5")
const readWholeNumber = (value) => {
  const number = Number(value);
  return Number.isInteger(number) && number >= 1 ? number : null;
};

// Saves the one settings record.
// payload: { ackDeadlineMinutes, backEntryDeadlineHours, procedureReviewMonths, timeZone,
//            improvementOwner: { accountId, name }, improvementProjectId, improvementIssueTypeId }
// The improvement owner, project and issue type may be empty for now; Close the Gaps needs them.
resolver.define(
  'saveSettings',
  adminOnly(async ({ payload }) => {
    const ackDeadlineMinutes = readWholeNumber(payload.ackDeadlineMinutes);
    const backEntryDeadlineHours = readWholeNumber(payload.backEntryDeadlineHours);
    const procedureReviewMonths = readWholeNumber(payload.procedureReviewMonths);
    const timeZone = cleanText(payload.timeZone);
    const ownerAccountId = cleanText(payload.improvementOwner?.accountId);
    const improvementProjectId = cleanText(payload.improvementProjectId);
    const improvementIssueTypeId = cleanText(payload.improvementIssueTypeId);

    if (!ackDeadlineMinutes) {
      return { error: 'The acknowledgement deadline must be a whole number of minutes, at least 1.' };
    }
    if (!backEntryDeadlineHours) {
      return { error: 'The back-entry deadline must be a whole number of hours, at least 1.' };
    }
    if (!procedureReviewMonths) {
      return { error: 'The procedure review period must be a whole number of months, at least 1.' };
    }
    if (!TIME_ZONES.includes(timeZone)) return { error: 'Please choose a time zone from the list.' };
    if (improvementIssueTypeId && !improvementProjectId) {
      return { error: 'Please choose a project for the issue type.' };
    }

    await saveSettings({
      ...(await getSettings()),
      ackDeadlineMinutes,
      backEntryDeadlineHours,
      procedureReviewMonths,
      timeZone,
      // null means nobody is chosen yet
      improvementOwner: ownerAccountId
        ? { accountId: ownerAccountId, name: cleanText(payload.improvementOwner?.name) }
        : null,
      improvementProjectId,
      improvementIssueTypeId,
    });
    return { ok: true };
  })
);

// ----- Phone tree -----

// The phone tree is one record: the whole call list, in calling order.
// Nothing saved yet means an empty list.
resolver.define(
  'getPhoneTree',
  adminOnly(async () => ({ phoneTree: (await getPhoneTree()) ?? [] }))
);

// Saves the whole call list. Adding, editing, moving and removing a row all send the new list.
// payload: { phoneTree: [{ name, role (optional), extension }, ...] } in calling order.
// order is worked out here from each row's place in the list (1, 2, 3...), so it's never typed.
resolver.define(
  'savePhoneTree',
  adminOnly(async ({ payload }) => {
    if (!Array.isArray(payload.phoneTree)) return { error: 'The phone tree must be a list.' };
    const phoneTree = payload.phoneTree.map((row, index) => ({
      order: index + 1,
      name: cleanText(row?.name),
      role: cleanText(row?.role),
      extension: cleanText(row?.extension),
    }));
    if (phoneTree.some((row) => !row.name)) return { error: 'Please enter a name.' };
    if (phoneTree.some((row) => !row.extension)) return { error: 'Please enter an extension.' };

    await savePhoneTree(phoneTree);
    return { ok: true };
  })
);

// ----- Demo (task #24) -----

// Loads the sample hospital. The admin who clicked becomes every coordinator and backup.
// Gives back { saved } with the counts, or { error } if something is already saved.
resolver.define(
  'loadDemoHospital',
  adminOnly(({ context }) => loadDemoHospital(context.accountId))
);

// Deletes everything Fallback has saved. Gives back how many records were deleted.
resolver.define(
  'resetAllData',
  adminOnly(async () => ({ deleted: await deleteAllRecords() }))
);

export const handler = resolver.getDefinitions();
