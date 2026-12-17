// Starts a downtime when a Jira incident affects one of the hospital's systems (task #25),
// and starts its recovery when the incident is resolved (task #31).
// Forge runs this in the background each time an issue is created or updated (see manifest.yml).

import api, { route } from '@forge/api';
import {
  createAcknowledgement,
  createActivation,
  createRecoveryTask,
  getActivation,
  getSettings,
  listAcknowledgements,
  listMappings,
  listSystems,
  saveActivation,
} from '../storage';
import demoHospital from '../demo/demo-hospital.json';

// Exact names only: "[System] Post-incident review" also has affected services,
// but it must not start a downtime. Renamed or translated types aren't recognised.
// The incident panel (task #26) uses this list too.
export const INCIDENT_TYPES = ['incident', '[system] incident'];

// Jira's name for the type of the "Affected services" field.
// The field's ID is different on every site, so the code looks for this type instead.
const SERVICE_FIELD_TYPE = 'com.atlassian.jira.plugins.service-entity:service-entity-field-cftype';

// Reads the issue as it is now, because the event can arrive a few minutes late.
// expand=schema makes Jira also say what type each field is.
// .asApp() because no person is using the app when an event arrives.
const readIssue = async (issueKey) => {
  const response = await api
    .asApp()
    .requestJira(route`/rest/api/3/issue/${issueKey}?expand=schema`);
  if (!response.ok) throw new Error(`Couldn't read ${issueKey} from Jira (status ${response.status})`);
  return response.json();
};

// Returns the IDs of the services the incident affects. An empty field is null in Jira.
// The issue must be read with expand=schema. The incident panel (task #26) uses this too.
export const getServiceIds = (issue) =>
  Object.keys(issue.schema)
    .filter((fieldId) => issue.schema[fieldId].custom === SERVICE_FIELD_TYPE)
    .flatMap((fieldId) => issue.fields[fieldId] ?? [])
    .map((service) => service.id);

// Starts an incident's downtime: one "waiting" acknowledgement per department, then the downtime itself.
// Used by the trigger below and by the incident panel's Activate (task #26).
// extraFields is added to the downtime, e.g. { systemPickedByAccountId } when a person chose the system.
// Returns true if this call started it, or false if the downtime already existed.
// The downtime is saved last. If something fails before that, running this again
// fills in what is missing, because nothing saved earlier is overwritten.
export const startDowntime = async (incidentKey, systemIds, departmentIds, extraFields = {}) => {
  await Promise.all(
    departmentIds.map((departmentId) =>
      createAcknowledgement({ activationId: incidentKey, departmentId, status: 'waiting' })
    )
  );
  return createActivation({
    id: incidentKey,
    type: 'unplanned',
    systemIds,
    incidentKey,
    startedAt: new Date().toISOString(),
    status: 'active',
    ...extraFields,
  });
};

// Ends a downtime and starts its recovery (task #31): one back-entry task per department,
// with the deadline from Settings. Stood-down departments get no task.
// Planned downtimes (#30) and drills (#36) call this too, when they end.
export const startRecovery = async (activation) => {
  // Same defaults as the Settings tab when nothing is saved yet
  const { backEntryDeadlineHours } = (await getSettings()) ?? demoHospital.settings;
  const endedAt = new Date().toISOString();
  const deadline = new Date(Date.parse(endedAt) + backEntryDeadlineHours * 60 * 60 * 1000).toISOString();

  const departments = (await listAcknowledgements(activation.id)).filter(
    (acknowledgement) => acknowledgement.status !== 'stood down'
  );
  // null counts mean nobody has logged anything yet ("Not started")
  await Promise.all(
    departments.map(({ departmentId }) =>
      createRecoveryTask({
        activationId: activation.id,
        departmentId,
        formsEntered: null,
        formsTotal: null,
        deadline,
        doneAt: null,
      })
    )
  );

  // The downtime is saved last, like when it starts: if a task fails to save,
  // the next update to the incident runs this again and fills in what is missing.
  // With every department stood down there is nothing to recover, so it closes straight away.
  await saveActivation({
    ...activation,
    endedAt,
    status: departments.length > 0 ? 'recovering' : 'closed',
  });
  console.log(`${activation.id}: recovery started for`, departments.map(({ departmentId }) => departmentId));
};

export const handleIncident = async (event) => {
  const incidentKey = event.issue.key;

  // This incident already started a downtime. Services added to it later are not picked up.
  // The only thing left to watch for is the incident being resolved.
  // Reopening a resolved incident doesn't restart the downtime; recovery carries on.
  const existing = await getActivation(incidentKey);
  if (existing) {
    if (existing.status !== 'active') return;
    const current = await readIssue(incidentKey);
    if (current.fields.status.statusCategory.key === 'done') await startRecovery(existing);
    return;
  }

  const issue = await readIssue(incidentKey);
  if (!INCIDENT_TYPES.includes(issue.fields.issuetype.name.toLowerCase())) return;
  if (issue.fields.status.statusCategory.key === 'done') return; // already resolved

  const serviceIds = getServiceIds(issue);
  if (serviceIds.length === 0) return;

  // Systems without a Jira service ID never match, because serviceIds holds only real IDs
  const systems = (await listSystems()).filter((system) => serviceIds.includes(system.jiraServiceId));
  if (systems.length === 0) {
    // Shown in "forge logs", so an admin can copy the ID into Fallback's setup
    console.log(`${incidentKey}: no system in Fallback has these Jira service IDs:`, serviceIds);
    return;
  }
  const systemIds = systems.map((system) => system.id);

  // A department mapped to two affected systems is listed once, so it acknowledges once
  const mappings = (await Promise.all(systemIds.map((systemId) => listMappings(systemId)))).flat();
  const departmentIds = [...new Set(mappings.map((mapping) => mapping.departmentId))];
  if (departmentIds.length === 0) {
    console.log(`${incidentKey}: no departments are mapped to these systems:`, systemIds);
    return;
  }

  // If something fails, the next update to this incident runs all of this again
  await startDowntime(incidentKey, systemIds, departmentIds);
};
