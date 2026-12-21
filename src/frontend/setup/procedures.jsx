// Setup tab: the approved paper procedure each department follows when a system is down.
// One procedure per department-and-system pair (task #23, step 4).

import React, { useEffect, useState } from 'react';
import {
  Button,
  Checkbox,
  DatePicker,
  DynamicTable,
  ErrorMessage,
  Heading,
  HelperMessage,
  Inline,
  Label,
  Select,
  Stack,
  Text,
  TextArea,
  Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { StackedCards } from './parts';

// An empty form. isEdit is true while changing a saved procedure.
// steps is plain text with one step per line. New procedures start ticked as samples,
// so nothing is shown as real guidance by mistake; real hospitals untick it.
const emptyForm = {
  isEdit: false,
  departmentId: '',
  systemId: '',
  title: '',
  steps: '',
  version: '',
  approvedBy: '',
  approvedOn: '',
  isSample: true,
};

const head = {
  cells: [
    { key: 'department', content: 'Department' },
    { key: 'system', content: 'System' },
    { key: 'title', content: 'Title' },
    { key: 'version', content: 'Version' },
    { key: 'approved', content: 'Approved' },
    { key: 'sample', content: 'Sample' },
    { key: 'actions', content: '' },
  ],
};

// Turns saved records into dropdown choices: { label: name, value: id }
const toOptions = (records) => (records ?? []).map((r) => ({ label: r.name, value: r.id }));

// onSaved updates the counts in the page's banner
export const ProceduresScreen = ({ onSaved }) => {
  const [procedures, setProcedures] = useState(null); // null means "still loading"
  const [departments, setDepartments] = useState([]);
  const [systems, setSystems] = useState([]);
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  // Gets procedures, departments and systems from the backend (src/resolvers/setup.js)
  const loadAll = async () => {
    try {
      const [procedureResult, departmentResult, systemResult] = await Promise.all([
        invoke('listProcedures'),
        invoke('listDepartments'),
        invoke('listSystems'),
      ]);
      const failed = [procedureResult, departmentResult, systemResult].find((r) => r.error);
      if (failed) {
        setError(failed.error);
        return;
      }
      setDepartments(departmentResult.departments);
      setSystems(systemResult.systems);
      setProcedures(procedureResult.procedures);
    } catch (err) {
      console.error("Couldn't load the procedures:", err);
      setError("Couldn't load the procedures. Reload the page to try again.");
    }
  };

  useEffect(() => {
    loadAll();
  }, []);

  const departmentOptions = toOptions(departments);
  const systemOptions = toOptions(systems);
  // Shows a saved ID as its name, or the ID itself if that record is gone
  const nameOf = (options, id) => options.find((option) => option.value === id)?.label ?? id;

  const update = (changes) => setForm((current) => ({ ...current, ...changes }));

  const showForm = (newForm) => {
    setForm(newForm);
    setError(null);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const result = await invoke('saveProcedure', form);
      if (result.error) {
        setError(result.error); // e.g. no department or no steps: nothing was saved
      } else {
        showForm(emptyForm);
        onSaved();
        await loadAll();
      }
    } catch (err) {
      console.error("Couldn't save the procedure:", err);
      setError("Couldn't save. Check your connection and try again.");
    }
    setSaving(false);
  };

  const edit = (procedure) =>
    showForm({
      isEdit: true,
      departmentId: procedure.departmentId,
      systemId: procedure.systemId,
      title: procedure.title ?? '',
      steps: (procedure.steps ?? []).join('\n'),
      version: procedure.version ?? '',
      approvedBy: procedure.approvedBy ?? '',
      approvedOn: procedure.approvedOn ?? '',
      isSample: Boolean(procedure.label),
    });

  const rows = (procedures ?? []).map((procedure) => ({
    key: `${procedure.departmentId}:${procedure.systemId}`,
    cells: [
      { key: 'department', content: nameOf(departmentOptions, procedure.departmentId) },
      { key: 'system', content: nameOf(systemOptions, procedure.systemId) },
      { key: 'title', content: procedure.title || '—' },
      { key: 'version', content: procedure.version || '—' },
      {
        key: 'approved',
        content: [procedure.approvedBy, procedure.approvedOn].filter(Boolean).join(', ') || '—',
      },
      { key: 'sample', content: procedure.label ? 'Yes' : 'No' },
      { key: 'actions', content: <Button onClick={() => edit(procedure)}>Edit</Button> },
    ],
  }));

  return (
    // The table full width in a white card, and the form under it in a pale blue card
    <StackedCards
      list={
        <DynamicTable
          head={head}
          rows={rows}
          isLoading={procedures === null && !error}
          // Still null here means the list couldn't be loaded, so it may not really be empty
          emptyView={
            <Text>{procedures === null ? "Couldn't load the procedures. Reload the page to try again." : 'No procedures yet.'}</Text>
          }
        />
      }
      form={
        <Stack space="space.100">
          <Heading as="h3">{form.isEdit ? 'Edit procedure' : 'Add a procedure'}</Heading>
          {form.isEdit && (
            <Text>
              The department and system can't be changed. To use other ones, add a new procedure.
            </Text>
          )}

          <Label labelFor="procedure-department">Department</Label>
          <Select
            inputId="procedure-department"
            options={departmentOptions}
            value={departmentOptions.find((o) => o.value === form.departmentId) ?? null}
            onChange={(option) => update({ departmentId: option?.value ?? '' })}
            isDisabled={form.isEdit}
          />

          <Label labelFor="procedure-system">System</Label>
          <Select
            inputId="procedure-system"
            options={systemOptions}
            value={systemOptions.find((o) => o.value === form.systemId) ?? null}
            onChange={(option) => update({ systemId: option?.value ?? '' })}
            isDisabled={form.isEdit}
          />

          <Label labelFor="procedure-title">Title (optional)</Label>
          <Textfield
            id="procedure-title"
            value={form.title}
            onChange={(event) => update({ title: event.target.value })}
          />
          <HelperMessage>No patient details</HelperMessage>

          <Label labelFor="procedure-steps">Steps (one per line)</Label>
          <TextArea
            id="procedure-steps"
            value={form.steps}
            minimumRows={6}
            onChange={(event) => update({ steps: event.target.value })}
          />
          <HelperMessage>No patient details</HelperMessage>

          <Label labelFor="procedure-version">Version</Label>
          <Textfield
            id="procedure-version"
            value={form.version}
            onChange={(event) => update({ version: event.target.value })}
          />

          <Label labelFor="procedure-approved-by">Approved by</Label>
          <Textfield
            id="procedure-approved-by"
            value={form.approvedBy}
            onChange={(event) => update({ approvedBy: event.target.value })}
          />

          <Label labelFor="procedure-approved-on">Approved on</Label>
          <DatePicker
            id="procedure-approved-on"
            value={form.approvedOn}
            placeholder="Select a date"
            onChange={(value) => update({ approvedOn: value ?? '' })}
          />

          <Checkbox
            label="SAMPLE, NOT CLINICAL GUIDANCE (untick for a real, approved procedure)"
            isChecked={form.isSample}
            onChange={(event) => update({ isSample: event.target.checked })}
          />

          {error && <ErrorMessage>{error}</ErrorMessage>}
          <Inline space="space.100">
            <Button appearance="primary" onClick={save} isDisabled={saving}>
              Save
            </Button>
            {form.isEdit && <Button onClick={() => showForm(emptyForm)}>Cancel</Button>}
          </Inline>
        </Stack>
      }
    />
  );
};
