// Loads the sample hospital from demo-hospital.json into Fallback's storage (task #24).
// Backend only: screens can't use this file directly.

import demoHospital from './demo-hospital.json';
import {
  hasAnyRecords,
  saveDepartment,
  saveMapping,
  savePhoneTree,
  saveProcedure,
  saveSettings,
  saveSystem,
} from '../storage';

// Saves the whole sample hospital. accountId is the Jira account of the admin who clicked Load.
// That account gets every coordinator and backup role, but the sample names stay on screen.
// Returns { saved } with how many of each record were saved,
// or { error } if something is already saved. In that case nothing is changed.
export const loadDemoHospital = async (accountId) => {
  if (!accountId) throw new Error('loadDemoHospital needs the account ID of the admin who clicked Load');

  if (await hasAnyRecords()) {
    return { error: 'Fallback already has saved data. Reset first, then load the demo hospital.' };
  }

  // Adds the account to a role. A role left empty (null) in the sample stays empty.
  const addAccount = (person) => person && { ...person, accountId };

  const departments = demoHospital.departments.map((department) => ({
    ...department,
    coordinator: addAccount(department.coordinator),
    backup: addAccount(department.backup),
  }));

  // The Jira project and issue type for improvement tasks are left out on purpose:
  // they differ per site, so an admin has to choose them in setup.
  const settings = {
    ...demoHospital.settings,
    improvementOwner: { name: 'Sample improvement owner', accountId },
  };

  await Promise.all([
    ...demoHospital.systems.map((system) => saveSystem(system)),
    ...departments.map((department) => saveDepartment(department)),
    ...demoHospital.procedures.map((procedure) => saveProcedure(procedure)),
    ...demoHospital.mapping.map((mapping) => saveMapping(mapping)),
    savePhoneTree(demoHospital.phoneTree),
    saveSettings(settings),
  ]);

  return {
    saved: {
      systems: demoHospital.systems.length,
      departments: departments.length,
      procedures: demoHospital.procedures.length,
      mappings: demoHospital.mapping.length,
      phoneTree: 1, // one record that holds the whole list of contacts
      settings: 1,
    },
  };
};
