// Setup tab: the phone tree, a call list for passing the news on when nothing digital works
// (task #23, step 7). It's one saved list, so every change saves the whole list again.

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
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { StackedCards } from './parts';

const emptyForm = { name: '', role: '', extension: '' };

const head = {
  cells: [
    { key: 'order', content: 'Order' },
    { key: 'name', content: 'Name' },
    { key: 'role', content: 'Role' },
    { key: 'extension', content: 'Extension' },
    { key: 'actions', content: '' },
  ],
};

export const PhoneTreeScreen = () => {
  const [phoneTree, setPhoneTree] = useState(null); // null means "still loading" or "couldn't load"
  const [form, setForm] = useState(emptyForm);
  // The place in the list of the row being edited, or null when adding a new row
  const [editingIndex, setEditingIndex] = useState(null);
  const [error, setError] = useState(null);
  const [saving, setSaving] = useState(false);

  // Gets the saved list from the backend (src/resolvers/setup.js).
  // If that fails, the list goes back to null. An old list could be missing the latest change,
  // and saving it again would undo that change.
  const loadPhoneTree = async () => {
    try {
      const result = await invoke('getPhoneTree');
      setPhoneTree(result.error ? null : result.phoneTree);
      if (result.error) setError(result.error);
    } catch (err) {
      console.error("Couldn't load the phone tree:", err);
      setPhoneTree(null);
      setError("Couldn't load the phone tree. Reload the page to try again.");
    }
  };

  useEffect(() => {
    loadPhoneTree();
  }, []);

  const showForm = (newForm, index) => {
    setForm(newForm);
    setEditingIndex(index);
    setError(null);
  };

  // Saves a changed copy of the list. The table only changes once the save worked.
  // Gives back true if it was saved.
  const saveList = async (newList) => {
    setSaving(true);
    setError(null);
    let saved = false;
    try {
      const result = await invoke('savePhoneTree', { phoneTree: newList });
      if (result.error) {
        setError(result.error); // e.g. no name: nothing was saved
      } else {
        saved = true;
        await loadPhoneTree();
      }
    } catch (err) {
      console.error("Couldn't save the phone tree:", err);
      setError("Couldn't save. Check your connection and try again.");
    }
    setSaving(false);
    return saved;
  };

  // Adds the form as a new last row, or puts it in place of the row being edited
  const saveForm = async () => {
    // Without the saved list, saving would replace everyone in it with just this one person
    if (phoneTree === null) return;
    const newList =
      editingIndex === null
        ? [...phoneTree, form]
        : phoneTree.map((row, index) => (index === editingIndex ? form : row));
    if (await saveList(newList)) {
      // Empties the form but keeps any error, so a failed reload after the save still shows
      setForm(emptyForm);
      setEditingIndex(null);
    }
  };

  // Swaps a row with the one above (step -1) or below (step 1)
  const move = (index, step) => {
    const newList = [...phoneTree];
    [newList[index], newList[index + step]] = [newList[index + step], newList[index]];
    saveList(newList);
  };

  const remove = (index) => saveList(phoneTree.filter((row, i) => i !== index));

  // Moving or removing rows while one is being edited would change which row the form belongs to,
  // so those buttons wait until the edit is saved or cancelled
  const isLocked = saving || editingIndex !== null;
  const rowCount = (phoneTree ?? []).length;

  const rows = (phoneTree ?? []).map((row, index) => ({
    key: String(index),
    cells: [
      { key: 'order', content: index + 1 },
      { key: 'name', content: row.name },
      { key: 'role', content: row.role || '—' },
      { key: 'extension', content: row.extension },
      {
        key: 'actions',
        content: (
          <Inline space="space.050">
            <Button
              onClick={() =>
                showForm({ name: row.name, role: row.role ?? '', extension: row.extension }, index)
              }
              isDisabled={saving}
            >
              Edit
            </Button>
            <Button onClick={() => move(index, -1)} isDisabled={isLocked || index === 0}>
              Move up
            </Button>
            <Button onClick={() => move(index, 1)} isDisabled={isLocked || index === rowCount - 1}>
              Move down
            </Button>
            <Button onClick={() => remove(index)} isDisabled={isLocked}>
              Remove
            </Button>
          </Inline>
        ),
      },
    ],
  }));

  return (
    // The table full width in a white card, and the form under it in a pale blue card
    <StackedCards
      list={
        <DynamicTable
          head={head}
          rows={rows}
          isLoading={phoneTree === null && !error}
          // Still null here means the list couldn't be loaded, so it may not really be empty
          emptyView={
            <Text>{phoneTree === null ? "Couldn't load the phone tree. Reload the page to try again." : 'No one in the phone tree yet.'}</Text>
          }
        />
      }
      form={
        <Stack space="space.100">
          <Heading as="h3">{editingIndex === null ? 'Add a person' : 'Edit person'}</Heading>
          <Label labelFor="phone-tree-name">Name</Label>
          <Textfield
            id="phone-tree-name"
            value={form.name}
            onChange={(event) => setForm({ ...form, name: event.target.value })}
          />
          <Label labelFor="phone-tree-role">Role (optional)</Label>
          <Textfield
            id="phone-tree-role"
            value={form.role}
            onChange={(event) => setForm({ ...form, role: event.target.value })}
          />
          <Label labelFor="phone-tree-extension">Extension</Label>
          <Textfield
            id="phone-tree-extension"
            value={form.extension}
            onChange={(event) => setForm({ ...form, extension: event.target.value })}
          />
          <HelperMessage>Work extensions or desk phones only, never personal numbers.</HelperMessage>

          {error && <ErrorMessage>{error}</ErrorMessage>}
          <Inline space="space.100">
            <Button appearance="primary" onClick={saveForm} isDisabled={saving || phoneTree === null}>
              Save
            </Button>
            {editingIndex !== null && (
              <Button onClick={() => showForm(emptyForm, null)}>Cancel</Button>
            )}
          </Inline>
        </Stack>
      }
    />
  );
};
