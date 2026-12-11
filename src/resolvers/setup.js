// Backend for the setup screens (task #23).
// Only Jira admins may change setup (docs/ARCHITECTURE.md, section 7),
// so every action here checks that first. Hiding a button on screen is not enough.

import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';
import { getSystem, listSystems, saveSystem } from '../storage';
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

export const handler = resolver.getDefinitions();
