// Setup tab: which departments depend on which system (task #23, step 5).
// When a system is down, each department mapped to it follows its procedure for that system.

import React, { useEffect, useState } from 'react';
import {
  Button,
  DynamicTable,
  ErrorMessage,
  Heading,
  Inline,
  Label,
  Select,
  Stack,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { TwoCards } from './parts';

const emptyForm = { systemId: '', departmentId: '' };

const head = {
  cells: [
    { key: 'system', content: 'System' },
    { key: 'department', content: 'Department' },
    { key: 'procedure', content: 'Procedure' },
  ],
};

// Turns saved records into dropdown choices: { label: name, value: id }
const toOptions = (records) => (records ?? []).map((r) => ({ label: r.name, value: r.id }));

export const MappingScreen = () => {
  const [mappings, setMappings] = useState(null); // null means "still loading"
  const [procedures, setProcedures] = useState([]);
  const [departments, setDepartments] = useState([]);
  const [systems, setSystems] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  // Gets mappings, procedures, departments and systems from the backend (src/resolvers/setup.js)
  const loadAll = async () => {
    try {
      const results = await Promise.all([
        invoke('listMappings'),
        invoke('listProcedures'),
        invoke('listDepartments'),
        invoke('listSystems'),
      ]);
      const failed = results.find((r) => r.error);
      if (failed) {
        setError(failed.error);
        return;
      }
      const [mappingResult, procedureResult, departmentResult, systemResult] = results;
      setProcedures(procedureResult.procedures);
      setDepartments(departmentResult.departments);
      setSystems(systemResult.systems);
      setMappings(mappingResult.mappings);
    } catch (err) {
      console.error("Couldn't load the mappings:", err);
      setError("Couldn't load the mappings. Reload the page to try again.");
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const departmentOptions = toOptions(departments);
  const systemOptions = toOptions(systems);
  // Shows a saved ID as its name, or the ID itself if that record is gone
  const nameOf = (options, id) => options.find((option) => option.value === id)?.label ?? id;
  // The procedure that department follows when that system is down
  const procedureTitle = (mapping) =>
    procedures.find(
      (p) => p.departmentId === mapping.departmentId && p.systemId === mapping.systemId
    )?.title || '—';

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const result = await invoke('saveMapping', form);
      if (result.error) {
        setError(result.error); // e.g. no procedure for this pair yet: nothing was saved
      } else {
        setForm(emptyForm);
        await loadAll();
      }
    } catch (err) {
      console.error("Couldn't save the mapping:", err);
      setError("Couldn't save. Check your connection and try again.");
    }
    setSaving(false);
  };

  const rows = (mappings ?? []).map((mapping) => ({
    key: `${mapping.systemId}:${mapping.departmentId}`,
    cells: [
      { key: 'system', content: nameOf(systemOptions, mapping.systemId) },
      { key: 'department', content: nameOf(departmentOptions, mapping.departmentId) },
      { key: 'procedure', content: procedureTitle(mapping) },
    ],
  }));

  return (
    // The table in a white card and the form in a pale blue card, side by side on a wide screen
    <TwoCards
      list={
        <DynamicTable
          head={head}
          rows={rows}
          isLoading={mappings === null && !error}
          // Still null here means the list couldn't be loaded, so it may not really be empty
          emptyView={
            <Text>{mappings === null ? "Couldn't load the mappings. Reload the page to try again." : 'No mappings yet.'}</Text>
          }
        />
      }
      form={
        <Stack space="space.100">
          <Heading as="h3">Map a department to a system</Heading>

          <Label labelFor="mapping-system">System</Label>
          <Select
            inputId="mapping-system"
            options={systemOptions}
            value={systemOptions.find((o) => o.value === form.systemId) ?? null}
            onChange={(option) => setForm({ ...form, systemId: option?.value ?? '' })}
          />

          <Label labelFor="mapping-department">Department</Label>
          <Select
            inputId="mapping-department"
            options={departmentOptions}
            value={departmentOptions.find((o) => o.value === form.departmentId) ?? null}
            onChange={(option) => setForm({ ...form, departmentId: option?.value ?? '' })}
          />

          {error && <ErrorMessage>{error}</ErrorMessage>}
          <Inline space="space.100">
            <Button appearance="primary" onClick={save} isDisabled={saving}>
              Save
            </Button>
          </Inline>
        </Stack>
      }
    />
  );
};
