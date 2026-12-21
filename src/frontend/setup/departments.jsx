// Setup tab: the hospital's departments, each with a coordinator and an optional backup
// coordinator, and a work extension for each (task #23, step 3).

import React, { useEffect, useState } from 'react';
import {
  Button,
  DynamicTable,
  ErrorMessage,
  Heading,
  HelperMessage,
  Inline,
  Label,
  Stack,
  Text,
  Textfield,
  UserPicker,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { StackedCards } from './parts';

// One person in the form. accountId and name come from the user picker.
// typedAccountId and typedName are typed by hand, for portal-only customers the picker
// can't find. The backend refuses the form if both ways are used for the same person.
const emptyPerson = { accountId: '', name: '', typedAccountId: '', typedName: '', extension: '' };
// An empty form. id stays null for a new department and is filled in when editing one.
const emptyForm = { id: null, name: '', coordinator: emptyPerson, backup: emptyPerson };

const head = {
  cells: [
    { key: 'name', content: 'Name' },
    { key: 'coordinator', content: 'Coordinator' },
    { key: 'backup', content: 'Backup coordinator' },
    { key: 'id', content: 'ID' },
    { key: 'actions', content: '' },
  ],
};

// Shows a person as "Carla Dimaano, ext. 2101", or a dash if there's nobody
const describePerson = (person) => {
  if (!person) return '—';
  return person.extension ? `${person.name}, ext. ${person.extension}` : person.name;
};

// Puts a saved person back into the form for editing.
// Portal-only customers have account IDs starting with "qm:" and the picker can't find them,
// so they go back into the typed boxes. Everyone else goes back into the picker.
const toPersonForm = (person) => {
  if (!person) return emptyPerson;
  const extension = person.extension ?? '';
  if (person.accountId?.startsWith('qm:')) {
    return { ...emptyPerson, typedAccountId: person.accountId, typedName: person.name, extension };
  }
  return { ...emptyPerson, accountId: person.accountId ?? '', name: person.name ?? '', extension };
};

// onSaved updates the counts in the page's banner
export const DepartmentsScreen = ({ onSaved }) => {
  const [departments, setDepartments] = useState(null); // null means "still loading"
  const [form, setForm] = useState(emptyForm);
  // The user pickers can't be changed from code once shown. Changing this number
  // redraws the form, so the pickers show the right person after Edit, Cancel or Save.
  const [formVersion, setFormVersion] = useState(0);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  // Gets the saved departments from the backend (src/resolvers/setup.js)
  const loadDepartments = async () => {
    try {
      const result = await invoke('listDepartments');
      if (result.error) setError(result.error);
      else setDepartments(result.departments);
    } catch (err) {
      console.error("Couldn't load the departments:", err);
      setError("Couldn't load the departments. Reload the page to try again.");
    }
  };

  useEffect(() => {
    loadDepartments();
  }, []);

  // Changes part of one person in the form. role is 'coordinator' or 'backup'.
  const updatePerson = (role, changes) =>
    setForm((current) => ({ ...current, [role]: { ...current[role], ...changes } }));

  // The picker gives a user object when someone is chosen, and nothing when it's cleared
  const pickPerson = (role) => (user) =>
    updatePerson(role, { accountId: user?.id ?? '', name: user?.name ?? '' });

  const showForm = (newForm) => {
    setForm(newForm);
    setError(null);
    setFormVersion((version) => version + 1);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const result = await invoke('saveDepartment', form);
      if (result.error) {
        setError(result.error); // e.g. an empty name or no coordinator: nothing was saved
      } else {
        showForm(emptyForm);
        onSaved();
        await loadDepartments();
      }
    } catch (err) {
      console.error("Couldn't save the department:", err);
      setError("Couldn't save. Check your connection and try again.");
    }
    setSaving(false);
  };

  const edit = (department) =>
    showForm({
      id: department.id,
      name: department.name,
      coordinator: toPersonForm(department.coordinator),
      backup: toPersonForm(department.backup),
    });

  // The fields for one person: the picker first, then the typed boxes, then the extension.
  // role is 'coordinator' or 'backup'; label is what the screen calls that person.
  const personFields = (role, label, isRequired) => (
    <>
      <UserPicker
        name={role}
        label={isRequired ? label : `${label} (optional)`}
        isRequired={isRequired}
        defaultValue={form[role].accountId || undefined}
        onChange={pickPerson(role)}
      />
      <Text>
        Can't find them in the list? Portal-only customers don't show up there. Type their account
        ID and display name instead.
      </Text>
      <Label labelFor={`${role}-account-id`}>{label}'s account ID</Label>
      <Textfield
        id={`${role}-account-id`}
        value={form[role].typedAccountId}
        onChange={(event) => updatePerson(role, { typedAccountId: event.target.value })}
      />
      <Label labelFor={`${role}-display-name`}>{label}'s display name</Label>
      <Textfield
        id={`${role}-display-name`}
        value={form[role].typedName}
        onChange={(event) => updatePerson(role, { typedName: event.target.value })}
      />
      <Label labelFor={`${role}-extension`}>{label}'s work extension</Label>
      <Textfield
        id={`${role}-extension`}
        value={form[role].extension}
        onChange={(event) => updatePerson(role, { extension: event.target.value })}
      />
    </>
  );

  const rows = (departments ?? []).map((department) => ({
    key: department.id,
    cells: [
      { key: 'name', content: department.name },
      { key: 'coordinator', content: describePerson(department.coordinator) },
      { key: 'backup', content: describePerson(department.backup) },
      { key: 'id', content: department.id },
      { key: 'actions', content: <Button onClick={() => edit(department)}>Edit</Button> },
    ],
  }));

  return (
    // The table full width in a white card, and the form under it in a pale blue card
    <StackedCards
      list={
        <DynamicTable
          head={head}
          rows={rows}
          isLoading={departments === null && !error}
          // Still null here means the list couldn't be loaded, so it may not really be empty
          emptyView={
            <Text>{departments === null ? "Couldn't load the departments. Reload the page to try again." : 'No departments yet.'}</Text>
          }
        />
      }
      form={
        <Stack space="space.100" key={formVersion}>
          <Heading as="h3">{form.id ? 'Edit department' : 'Add a department'}</Heading>
          <Label labelFor="department-name">Name</Label>
          <Textfield
            id="department-name"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />

          {personFields('coordinator', 'Coordinator', true)}
          {personFields('backup', 'Backup coordinator', false)}
          <HelperMessage>Work extensions or desk phones only, never personal numbers.</HelperMessage>

          {error && <ErrorMessage>{error}</ErrorMessage>}
          <Inline space="space.100">
            <Button appearance="primary" onClick={save} isDisabled={saving}>
              Save
            </Button>
            {form.id && <Button onClick={() => showForm(emptyForm)}>Cancel</Button>}
          </Inline>
        </Stack>
      }
    />
  );
};
