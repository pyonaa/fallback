// Backend for the incident panel on Jira incidents (task #26).
// Step 1: only reads the incident's key and issue type, to check this works.

import Resolver from '@forge/resolver';
import api, { route } from '@forge/api';

const resolver = new Resolver();

// Reads the incident the panel is open on. The key comes from Forge (context), never from the page.
// .asUser() makes Jira answer as the person viewing, so they only see issues they're allowed to see.
// Returns { incidentKey, issueType }, or { error } (shown on the panel).
resolver.define('getIncident', async ({ context }) => {
  const incidentKey = context.extension?.issue?.key;
  if (!incidentKey) return { error: "Forge didn't say which issue this panel is on." };

  // fields=issuetype asks Jira for just the issue type, not the whole issue
  const response = await api.asUser().requestJira(route`/rest/api/3/issue/${incidentKey}?fields=issuetype`);
  if (!response.ok) {
    console.error(`${incidentKey}: couldn't read the issue (status ${response.status})`);
    return { error: `Couldn't read ${incidentKey} from Jira (status ${response.status}).` };
  }
  const issue = await response.json();
  return { incidentKey, issueType: issue.fields.issuetype.name };
});

export const handler = resolver.getDefinitions();
