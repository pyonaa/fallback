export { handler } from './resolvers';
export { handler as setupHandler } from './resolvers/setup';
export { handler as portalHandler } from './resolvers/portal';
export { handler as incidentPanelHandler } from './resolvers/incidentPanel';

// Task 19 test: gives the Rovo agent a fixed list of made-up downtimes.
// "payload" holds what the agent sends in, here an optional system name.
export const listActiveDowntimes = (payload) => {
  const downtimes = [
    { system: 'Lab orders', since: '10:42', departments: ['Emergency', 'ICU', 'Laboratory'] },
    { system: 'Pharmacy', since: '11:05', departments: ['Pharmacy', 'Ward 3B'] },
  ];
  // If the agent asked about one system, keep only that one
  const wanted = payload?.system?.toLowerCase();
  const result = wanted ? downtimes.filter((d) => d.system.toLowerCase() === wanted) : downtimes;
  return { label: 'SAMPLE DATA, NOT A REAL DOWNTIME', downtimes: result };
};

// Starts a downtime when a Jira incident affects a hospital system (task #25)
export { handleIncident } from './triggers/incident';

// Every 5 minutes: escalates departments that missed the deadline (task #29)
export { handleFiveMinuteCheck } from './triggers/fiveMinuteCheck';
