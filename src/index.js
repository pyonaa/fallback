export { handler } from './resolvers';
export { handler as setupHandler } from './resolvers/setup';
export { handler as portalHandler } from './resolvers/portal';
export { handler as incidentPanelHandler } from './resolvers/incidentPanel';

// Adds the readiness report's actions to the main resolver above (task #37).
// Nothing is imported by name, but it is needed: without this line the report can't load.
import './resolvers/report';

// The Downtime Coach agent's actions in Rovo chat (task #38)
export {
  getProcedureAction,
  acknowledgeAction,
  logBackEntryAction,
  listOutstandingAction,
} from './resolvers/agent';

// Starts a downtime when a Jira incident affects a hospital system (task #25)
export { handleIncident } from './triggers/incident';

// Every 5 minutes: escalates departments that missed the deadline (task #29)
export { handleFiveMinuteCheck } from './triggers/fiveMinuteCheck';
