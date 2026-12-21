// The setup page under Jira admin settings (task #23).
// Checks that the person is a Jira admin, then shows one tab per setup screen.

import React, { useEffect, useState } from 'react';
import ForgeReconciler, {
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
import { SetupBanner } from './parts';

const App = () => {
  const [isAdmin, setIsAdmin] = useState(null); // null means "still checking"
  const [error, setError] = useState(null);
  const [openTab, setOpenTab] = useState(0); // the number of the open tab, starting at 0
  const [counts, setCounts] = useState(null); // the banner's numbers; null shows "–"

  // Counts the saved systems, departments and procedures for the banner.
  // If that fails, the tiles show "–" and no message: the open tab shows its own errors.
  const loadCounts = async () => {
    try {
      const results = await Promise.all([
        invoke('listSystems'),
        invoke('listDepartments'),
        invoke('listProcedures'),
      ]);
      if (results.some((result) => result.error)) {
        setCounts(null);
        return;
      }
      const [systemResult, departmentResult, procedureResult] = results;
      setCounts({
        systems: systemResult.systems.length,
        departments: departmentResult.departments.length,
        procedures: procedureResult.procedures.length,
      });
    } catch (err) {
      console.error("Couldn't count the setup records:", err);
      setCounts(null);
    }
  };

  // Counts again each time another tab is opened. Screens also call loadCounts after a save.
  useEffect(() => {
    if (isAdmin) loadCounts();
  }, [isAdmin, openTab]);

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
      <SetupBanner counts={counts} />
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
          <TabPanel>{openTab === 0 && <SystemsScreen onSaved={loadCounts} />}</TabPanel>
          <TabPanel>{openTab === 1 && <DepartmentsScreen onSaved={loadCounts} />}</TabPanel>
          <TabPanel>{openTab === 2 && <ProceduresScreen onSaved={loadCounts} />}</TabPanel>
          <TabPanel>{openTab === 3 && <MappingScreen />}</TabPanel>
          <TabPanel>{openTab === 4 && <SettingsScreen />}</TabPanel>
          <TabPanel>{openTab === 5 && <PhoneTreeScreen />}</TabPanel>
          <TabPanel>{openTab === 6 && <DemoScreen onSaved={loadCounts} />}</TabPanel>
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
