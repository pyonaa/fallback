// Backend for the setup screens (task #23).
// Only Jira admins may change setup (docs/ARCHITECTURE.md, section 7),
// so every action here checks that first. Hiding a button on screen is not enough.

import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import {
  getDepartment,
  getSystem,
  listDepartments,
  listSystems,
  saveDepartment,
  saveSystem,
} from '../storage';
import { makeId } from '../storage/makeId';

const resolver = new Resolver();

// Asks Jira whether the person using the page has the "Administer Jira" permission.
// .asUser() makes Jira answer about that person, not about the app.
const isJiraAdmin = async () => {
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

export const handler = resolver.getDefinitions();
