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
import { DemoScreen } from './demo';

const App = () => {
  const [isAdmin, setIsAdmin] = useState(null); // null means "still checking"
  const [error, setError] = useState(null);
  const [openTab, setOpenTab] = useState(0); // the number of the open tab, starting at 0

  useEffect(() => {
    // "invoke" calls the backend function with that name, in src/resolvers/setup.js
    invoke('checkAdmin')
      .then((result) => setIsAdmin(result.isAdmin))
      .catch((err) => {
        console.error("Couldn't check Jira admin permission:", err);
        setError("Couldn't check your permissions. Reload the page to try again.");
      });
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
        <Tabs id="setup-tabs" selected={openTab} onChange={setOpenTab}>
          <TabList>
            <Tab>Systems</Tab>
            <Tab>Departments</Tab>
            <Tab>Procedures</Tab>
            <Tab>Mapping</Tab>
            <Tab>Settings</Tab>
            <Tab>Phone tree</Tab>
            <Tab>Demo</Tab>
          </TabList>
          {/* Only the open tab's screen is shown. Each time a tab is opened its screen
              starts fresh and loads its data again, so changes made on other tabs show up. */}
          <TabPanel>{openTab === 0 && <SystemsScreen />}</TabPanel>
          <TabPanel>{openTab === 1 && <DepartmentsScreen />}</TabPanel>
          <TabPanel>{openTab === 2 && <ProceduresScreen />}</TabPanel>
          <TabPanel>{openTab === 3 && <MappingScreen />}</TabPanel>
          <TabPanel>{openTab === 4 && <SettingsScreen />}</TabPanel>
          <TabPanel>{openTab === 5 && <PhoneTreeScreen />}</TabPanel>
          <TabPanel>{openTab === 6 && <DemoScreen />}</TabPanel>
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
