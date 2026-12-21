// Setup tab: the hospital's deadlines, time zone, and who gets improvement tasks
// from Close the Gaps (task #23, step 6). One settings record, so one form and no table.

import React, { useEffect, useState } from 'react';
import {
  Box,
  Button,
  ErrorMessage,
  HelperMessage,
  Label,
  SectionMessage,
  Select,
  Stack,
  Text,
  Textfield,
  UserPicker,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { FormCard } from './parts';

// The card fills the page, but the fields stop at about 480 px so they aren't too wide to read
const fieldsStyle = xcss({ maxWidth: '480px' });

// Turns a list of names into dropdown choices: { label: name, value: name }
const toNameOptions = (names) => names.map((name) => ({ label: name, value: name }));
// Turns Jira records into dropdown choices: { label: name, value: id }
const toOptions = (records) => records.map((r) => ({ label: r.name, value: r.id }));

export const SettingsScreen = () => {
  const [form, setForm] = useState(null); // null means "still loading"
  const [timeZones, setTimeZones] = useState([]);
  const [projects, setProjects] = useState([]);
  const [error, setError] = useState(null);
  const [message, setMessage] = useState(null);
  const [saving, setSaving] = useState(false);

  // Gets the settings and the Jira projects from the backend (src/resolvers/setup.js)
  useEffect(() => {
    const load = async () => {
      try {
        const [settingsResult, projectsResult] = await Promise.all([
          invoke('getSettings'),
          invoke('listJiraProjects'),
        ]);
        const failed = [settingsResult, projectsResult].find((r) => r.error);
        if (failed) {
          setError(failed.error);
          return;
        }
        const { settings } = settingsResult;
        setTimeZones(settingsResult.timeZones);
        setProjects(projectsResult.projects);
        // Numbers go into the form as text, because text boxes hold text
        setForm({
          ackDeadlineMinutes: String(settings.ackDeadlineMinutes ?? ''),
          backEntryDeadlineHours: String(settings.backEntryDeadlineHours ?? ''),
          procedureReviewMonths: String(settings.procedureReviewMonths ?? ''),
          timeZone: settings.timeZone ?? '',
          improvementOwner: settings.improvementOwner ?? { accountId: '', name: '' },
          improvementProjectId: settings.improvementProjectId ?? '',
          improvementIssueTypeId: settings.improvementIssueTypeId ?? '',
        });
      } catch (err) {
        console.error("Couldn't load the settings:", err);
        setError("Couldn't load the settings. Reload the page to try again.");
      }
    };
    load();
  }, []);

  const update = (changes) => {
    setForm((current) => ({ ...current, ...changes }));
    setMessage(null);
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const result = await invoke('saveSettings', form);
      if (result.error) setError(result.error); // e.g. a deadline of 0: nothing was saved
      else setMessage('Settings saved.');
    } catch (err) {
      console.error("Couldn't save the settings:", err);
      setError("Couldn't save. Check your connection and try again.");
    }
    setSaving(false);
  };

  if (!form) return error ? <ErrorMessage>{error}</ErrorMessage> : <Text>Loading settings...</Text>;

  const timeZoneOptions = toNameOptions(timeZones);
  const projectOptions = toOptions(projects);
  const chosenProject = projects.find((project) => project.id === form.improvementProjectId);
  const issueTypeOptions = toOptions(chosenProject?.issueTypes ?? []);

  // A text box for a whole number, with its label
  const numberField = (id, label, field) => (
    <>
      <Label labelFor={id}>{label}</Label>
      <Textfield
        id={id}
        type="number"
        value={form[field]}
        onChange={(event) => update({ [field]: event.target.value })}
      />
    </>
  );

  return (
    // The whole form in one pale blue card
    <FormCard>
      <Box xcss={fieldsStyle}>
        <Stack space="space.100">
          {numberField('settings-ack', 'Acknowledgement deadline (minutes)', 'ackDeadlineMinutes')}
          {numberField('settings-back-entry', 'Back-entry deadline (hours)', 'backEntryDeadlineHours')}
          {numberField('settings-review', 'Procedure review period (months)', 'procedureReviewMonths')}
  
          <Label labelFor="settings-time-zone">Time zone</Label>
          <Select
            inputId="settings-time-zone"
            options={timeZoneOptions}
            value={timeZoneOptions.find((o) => o.value === form.timeZone) ?? null}
            onChange={(option) => update({ timeZone: option?.value ?? '' })}
          />
  
          {/* Only the picker, no typed account ID: Jira tasks can only go to licensed users */}
          <UserPicker
            name="improvement-owner"
            label="Improvement owner"
            defaultValue={form.improvementOwner.accountId || undefined}
            onChange={(user) =>
              update({ improvementOwner: { accountId: user?.id ?? '', name: user?.name ?? '' } })
            }
          />
          <HelperMessage>Needed for Close the Gaps.</HelperMessage>
  
          <Label labelFor="settings-project">Improvement project</Label>
          <Select
            inputId="settings-project"
            options={projectOptions}
            value={projectOptions.find((o) => o.value === form.improvementProjectId) ?? null}
            // A new project has other issue types, so the issue type is cleared
            onChange={(option) =>
              update({ improvementProjectId: option?.value ?? '', improvementIssueTypeId: '' })
            }
            isClearable
          />
          <HelperMessage>Needed for Close the Gaps.</HelperMessage>
  
          <Label labelFor="settings-issue-type">Improvement issue type</Label>
          <Select
            inputId="settings-issue-type"
            options={issueTypeOptions}
            value={issueTypeOptions.find((o) => o.value === form.improvementIssueTypeId) ?? null}
            onChange={(option) => update({ improvementIssueTypeId: option?.value ?? '' })}
            isDisabled={!chosenProject}
            isClearable
          />
          <HelperMessage>Needed for Close the Gaps.</HelperMessage>
  
          {error && <ErrorMessage>{error}</ErrorMessage>}
          {message && (
            <SectionMessage appearance="success">
              <Text>{message}</Text>
            </SectionMessage>
          )}
          <Button appearance="primary" onClick={save} isDisabled={saving}>
            Save
          </Button>
        </Stack>
      </Box>
    </FormCard>
  );
};
