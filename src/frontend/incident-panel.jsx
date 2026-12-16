// Incident panel (task #26): shown on Jira incidents.
// Step 1: shows the incident key and issue type, as read by the backend (src/resolvers/incidentPanel.js).

import React, { useEffect, useState } from 'react';
import ForgeReconciler, { SectionMessage, Spinner, Stack, Text } from '@forge/react';
import { invoke } from '@forge/bridge';

const App = () => {
  const [result, setResult] = useState(null); // what the backend sent, or null while loading

  // Asked once when the panel opens. "invoke" calls getIncident in src/resolvers/incidentPanel.js.
  useEffect(() => {
    invoke('getIncident')
      .then(setResult)
      .catch((error) => {
        console.error("Couldn't load the incident panel:", error);
        setResult({ error: "Couldn't load. Check your connection and reload the page." });
      });
  }, []);

  if (!result) return <Spinner label="Loading" />;
  if (result.error) {
    return (
      <SectionMessage appearance="error">
        <Text>{result.error}</Text>
      </SectionMessage>
    );
  }
  return (
    <Stack space="space.050">
      <Text>{`Incident: ${result.incidentKey}`}</Text>
      <Text>{`Issue type: ${result.issueType}`}</Text>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
