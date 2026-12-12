// The setup page under Jira admin settings (task #23).
// Checks that the person is a Jira admin, then shows one tab per setup screen.

import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
  Heading,
  SectionMessage,
  Tab,
  TabList,
  TabPanel,
  Tabs,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { SystemsScreen } from './systems';
import { DepartmentsScreen } from './departments';
import { ProceduresScreen } from './procedures';
import { MappingScreen } from './mapping';
import { SettingsScreen } from './settings';
import { PhoneTreeScreen } from './phonetree';

const App = () => {
  const [isAdmin, setIsAdmin] = useState(null); // null means "still checking"
  const [error, setError] = useState(null);

  useEffect(() => {
    // "invoke" calls the backend function with that name, in src/resolvers/setup.js
    invoke('checkAdmin')
      .then((result) => setIsAdmin(result.isAdmin))
      .catch((err) => setError(err.message));
  }, []);

  return (
    <>
      <Heading as="h1">Fallback setup</Heading>
      {error && (
        <SectionMessage appearance="error" title="Something went wrong">
          <Text>{error}</Text>
        </SectionMessage>
      )}
      {!error && isAdmin === null && <Text>Checking your permissions...</Text>}
      {isAdmin === true && (
        <Tabs id="setup-tabs">
          <TabList>
            <Tab>Systems</Tab>
            <Tab>Departments</Tab>
            <Tab>Procedures</Tab>
            <Tab>Mapping</Tab>
            <Tab>Settings</Tab>
            <Tab>Phone tree</Tab>
          </TabList>
          <TabPanel>
            <SystemsScreen />
          </TabPanel>
          <TabPanel>
            <DepartmentsScreen />
          </TabPanel>
          <TabPanel>
            <ProceduresScreen />
          </TabPanel>
          <TabPanel>
            <MappingScreen />
          </TabPanel>
          <TabPanel>
            <SettingsScreen />
          </TabPanel>
          <TabPanel>
            <PhoneTreeScreen />
          </TabPanel>
        </Tabs>
      )}
      {isAdmin === false && (
        <SectionMessage appearance="warning" title="Jira admins only">
          <Text>Ask a Jira admin to change Fallback's setup.</Text>
        </SectionMessage>
      )}
    </>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
