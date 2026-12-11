// Starts a downtime when a Jira incident affects one of the hospital's systems (task #25).
// Forge runs this in the background each time an issue is created or updated (see manifest.yml).

import api, { route } from '@forge/api';
import {
  createAcknowledgement,
  createActivation,
  getActivation,
  listMappings,
  listSystems,
} from '../storage';

// Exact names only: "[System] Post-incident review" also has affected services,
// but it must not start a downtime. Renamed or translated types aren't recognised.
const INCIDENT_TYPES = ['incident', '[system] incident'];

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
const getServiceIds = (issue) =>
  Object.keys(issue.schema)
    .filter((fieldId) => issue.schema[fieldId].custom === SERVICE_FIELD_TYPE)
    .flatMap((fieldId) => issue.fields[fieldId] ?? [])
    .map((service) => service.id);

export const handleIncident = async (event) => {
  const incidentKey = event.issue.key;

  // This incident already started a downtime, so there is nothing left to do.
  // Services added to the incident later are not picked up.
  if (await getActivation(incidentKey)) return;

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

  // The downtime is saved last. If something fails before that, the next update
  // to this incident runs all of this again and fills in what is missing.
  await Promise.all(
    departmentIds.map((departmentId) =>
      createAcknowledgement({ activationId: incidentKey, departmentId, status: 'waiting' })
    )
  );
  await createActivation({
    id: incidentKey,
    type: 'unplanned',
    systemIds,
    incidentKey,
    startedAt: new Date().toISOString(),
    status: 'active',
  });
};
