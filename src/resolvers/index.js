import Resolver from '@forge/resolver';
import { kvs } from '@forge/kvs';

const resolver = new Resolver();

resolver.define('getText', (req) => {
  console.log(req);
  return 'Hello, world!';
});

// Task 18 test: runs when someone presses Acknowledge in the customer portal.
// "req.context" says who pressed it. We save only their account ID, account type and the time.
resolver.define('acknowledgeTest', async (req) => {
  console.log('Task 18 context:', req.context);
  const record = {
    accountId: req.context.accountId,
    accountType: req.context.accountType,
    pressedAt: new Date().toISOString(),
  };
  // Each press gets its own key (the time in milliseconds), so presses don't overwrite each other
  await kvs.set(`ack-test-${Date.now()}`, record);
  console.log('Task 18 saved:', record);
  return record;
});

export const handler = resolver.getDefinitions();