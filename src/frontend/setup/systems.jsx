// Setup tab: the hospital's systems, such as Lab orders or Pharmacy (task #23, step 2).

import React, { useEffect, useState } from 'react';
import {
  Button,
  DynamicTable,
  ErrorMessage,
  Heading,
  HelperMessage,
  Inline,
  Label,
  Lozenge,
  Stack,
  Text,
  Textfield,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { TwoCards } from './parts';

// An empty form. id stays null for a new system and is filled in when editing one.
const emptyForm = { id: null, name: '', jiraServiceId: '' };

const head = {
  cells: [
    { key: 'name', content: 'Name' },
    { key: 'service', content: 'Jira service ID' },
    { key: 'id', content: 'ID' },
    { key: 'actions', content: '' },
  ],
};

// onSaved updates the counts in the page's banner
export const SystemsScreen = ({ onSaved }) => {
  const [systems, setSystems] = useState(null); // null means "still loading"
  const [form, setForm] = useState(emptyForm);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  // Gets the saved systems from the backend (src/resolvers/setup.js)
  const loadSystems = async () => {
    try {
      const result = await invoke('listSystems');
      if (result.error) setError(result.error);
      else setSystems(result.systems);
    } catch (err) {
      console.error("Couldn't load the systems:", err);
      setError("Couldn't load the systems. Reload the page to try again.");
    }
  };

  useEffect(() => {
    loadSystems();
  }, []);

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const result = await invoke('saveSystem', form);
      if (result.error) {
        setError(result.error); // e.g. an empty name: nothing was saved
      } else {
        setForm(emptyForm);
        onSaved();
        await loadSystems();
      }
    } catch (err) {
      console.error("Couldn't save the system:", err);
      setError("Couldn't save. Check your connection and try again.");
    }
    setSaving(false);
  };

  const cancel = () => {
    setForm(emptyForm);
    setError(null);
  };

  const rows = (systems ?? []).map((system) => ({
    key: system.id,
    cells: [
      { key: 'name', content: system.name },
      {
        key: 'service',
        // Shows whether the system has a Jira service ID. Edit shows the ID itself.
        content: system.jiraServiceId ? (
          <Lozenge appearance="success">SERVICE LINKED</Lozenge>
        ) : (
          <Lozenge appearance="default">ASKS ON FIRST INCIDENT</Lozenge>
        ),
      },
      { key: 'id', content: system.id },
      {
        key: 'actions',
        content: (
          <Button
            onClick={() =>
              setForm({ id: system.id, name: system.name, jiraServiceId: system.jiraServiceId ?? '' })
            }
          >
            Edit
          </Button>
        ),
      },
    ],
  }));

  return (
    // The table in a white card and the form in a pale blue card, side by side on a wide screen
    <TwoCards
      list={
        <DynamicTable
          head={head}
          rows={rows}
          isLoading={systems === null && !error}
          // Still null here means the list couldn't be loaded, so it may not really be empty
          emptyView={
            <Text>{systems === null ? "Couldn't load the systems. Reload the page to try again." : 'No systems yet.'}</Text>
          }
        />
      }
      form={
        <Stack space="space.100">
          <Heading as="h3">{form.id ? 'Edit system' : 'Add a system'}</Heading>
          <Label labelFor="system-name">Name</Label>
          <Textfield
            id="system-name"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Label labelFor="system-service">Jira service ID</Label>
          <Textfield
            id="system-service"
            value={form.jiraServiceId}
            onChange={(event) => setForm({ ...form, jiraServiceId: event.target.value })}
          />
          <HelperMessage>
            Optional. Leave empty; Fallback asks on the first incident and remembers it.
          </HelperMessage>
          {error && <ErrorMessage>{error}</ErrorMessage>}
          <Inline space="space.100">
            <Button appearance="primary" onClick={save} isDisabled={saving}>
              Save
            </Button>
            {form.id && <Button onClick={cancel}>Cancel</Button>}
          </Inline>
        </Stack>
      }
    />
  );
};
