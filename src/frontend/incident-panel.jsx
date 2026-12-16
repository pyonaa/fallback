// Incident panel (task #26): shown on Jira incidents.
// Step 2: while the incident has no downtime yet, the incident team can start one here,
// choosing the system by hand when Fallback can't match the incident's affected service.
// The data comes from src/resolvers/incidentPanel.js.

import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Button,
  Checkbox,
  ErrorMessage,
  Label,
  LoadingButton,
  RequiredAsterisk,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';

// "1 department" or "4 departments"
const countText = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

const TEAM_ONLY = 'The incident team can activate it here.';

// "This will activate 4 departments: Emergency, ICU, Laboratory and Ward 3B."
const ReachLine = ({ reach }) => (
  <Text>{`This will activate ${countText(reach.departmentCount, 'department')}: ${reach.departmentNames}.`}</Text>
);

// The departments that will be activated, or a warning when there are none
const Reach = ({ reach }) =>
  reach.departmentCount > 0 ? (
    <ReachLine reach={reach} />
  ) : (
    <SectionMessage appearance="warning">
      <Text>{reach.noDepartmentsText}</Text>
    </SectionMessage>
  );

// The Activate button. Turned off, with the reason, when there are no departments to activate.
const ActivateButton = ({ label, hasDepartments, isSaving, onClick }) => (
  <Stack space="space.050" alignInline="start">
    <LoadingButton appearance="primary" isLoading={isSaving} isDisabled={!hasDepartments} onClick={onClick}>
      {label}
    </LoadingButton>
    {!hasDepartments && <Text color="color.text.subtle">Turned off: no departments to activate.</Text>}
  </Stack>
);

// What is said about "Remember this service" for the chosen system.
// The checkbox shows only when the incident has exactly one service and the system isn't linked to another.
const RememberPart = ({ serviceCount, system, remember, setRemember }) => {
  if (serviceCount > 1) {
    return (
      <Text color="color.text.subtle">
        {`This incident lists several services, so Fallback can't tell which one is ${system.name}. Link it in Fallback setup.`}
      </Text>
    );
  }
  if (serviceCount === 0) return null; // nothing to remember
  if (system.isLinked) {
    return (
      <Text color="color.text.subtle">
        {`${system.name} is already linked to another service. Change it in Fallback setup.`}
      </Text>
    );
  }
  return (
    <Checkbox
      label={`Remember this service for ${system.name}`}
      isChecked={remember}
      onChange={(event) => setRemember(event.target.checked)}
    />
  );
};

const App = () => {
  const [panel, setPanel] = useState(null); // what getPanel sent, or null before the first load
  const [loadFailed, setLoadFailed] = useState(false);
  const [systemId, setSystemId] = useState(null); // the system chosen in "Which system is down?"
  const [remember, setRemember] = useState(true); // "Remember this service", ticked by default
  const [systemError, setSystemError] = useState(false); // true after Activate with no system chosen
  const [isSaving, setIsSaving] = useState(false);
  const [saveFailed, setSaveFailed] = useState(false); // true when Activate didn't reach the backend
  const [notice, setNotice] = useState(null); // a message about the last Activate: { appearance, text }

  // "invoke" calls getPanel in src/resolvers/incidentPanel.js
  const load = useCallback(
    () =>
      invoke('getPanel')
        .then((result) => {
          setPanel(result);
          setLoadFailed(false);
        })
        .catch((error) => {
          console.error("Couldn't load the incident panel:", error);
          setLoadFailed(true);
        }),
    []
  );

  useEffect(() => {
    load();
  }, [load]);

  const chosen = panel?.systems?.find((system) => system.id === systemId);
  // The checkbox only counts when it is on screen
  const showsCheckbox = panel?.serviceCount === 1 && chosen && !chosen.isLinked;

  // Presses Activate. For "Activate now" no system is sent: the backend matches the services itself.
  const activate = async () => {
    if (panel.state === 'unmatched' && !chosen) {
      setSystemError(true);
      return;
    }
    setIsSaving(true);
    setSaveFailed(false);
    setNotice(null);
    try {
      // "invoke" calls activate in src/resolvers/incidentPanel.js
      const result = await invoke('activate', {
        systemId: panel.state === 'unmatched' ? chosen.id : null,
        remember: Boolean(showsCheckbox && remember),
      });
      if (result.ok) {
        // Step 3 replaces this with the full view
        setPanel({ state: 'started', systemNames: result.systemNames, departmentCount: result.departmentCount });
        if (result.rememberProblem) setNotice({ appearance: 'warning', text: result.rememberProblem });
      } else if (result.alreadyStarted) {
        setNotice({ appearance: 'information', text: 'This downtime was already started just now.' });
        await load();
      } else {
        // Something changed, so show the panel as it is now, with the reason above it
        setNotice({ appearance: 'error', text: result.error });
        await load();
      }
    } catch (error) {
      console.error("Couldn't activate:", error);
      setSaveFailed(true); // the choices stay as they are, so "Try again" sends them again
    }
    setIsSaving(false);
  };

  if (!panel && loadFailed) {
    return (
      <SectionMessage appearance="error">
        <Stack space="space.100" alignInline="start">
          <Text>Couldn't load. Check your connection and try again.</Text>
          <Button onClick={load}>Try again</Button>
        </Stack>
      </SectionMessage>
    );
  }
  if (!panel) return <Spinner label="Loading" />;

  const noticeMessage = notice && (
    <SectionMessage appearance={notice.appearance}>
      <Text>{notice.text}</Text>
    </SectionMessage>
  );
  const saveFailedMessage = saveFailed && (
    <SectionMessage appearance="error">
      <Stack space="space.100" alignInline="start">
        <Text>Couldn't activate. Check your connection and try again.</Text>
        <Button onClick={activate}>Try again</Button>
      </Stack>
    </SectionMessage>
  );

  if (panel.state === 'notIncident') return <Text>Fallback only works on incidents.</Text>;

  // The message already says why, so no notice is shown with it
  if (panel.state === 'resolved') {
    return (
      <SectionMessage appearance="information">
        <Text>This incident is already resolved, so there is nothing to activate.</Text>
      </SectionMessage>
    );
  }

  if (panel.state === 'started') {
    const were = panel.departmentCount === 1 ? 'was' : 'were';
    return (
      <Stack space="space.150">
        {noticeMessage}
        <Text>{`${panel.systemNames} is down. ${countText(panel.departmentCount, 'department')} ${were} activated.`}</Text>
      </Stack>
    );
  }

  if (panel.state === 'matched') {
    const matches =
      panel.systemCount === 1 ? "matches this incident's affected service" : "match this incident's affected services";
    return (
      <Stack space="space.150">
        {noticeMessage}
        <SectionMessage appearance="information">
          <Text>
            {`${panel.systemNames} ${matches}. Fallback starts the downtime by itself, usually within a few minutes.`}
          </Text>
          {!panel.canActivate && <Text>{TEAM_ONLY}</Text>}
        </SectionMessage>
        {panel.canActivate && (
          <>
            <Reach reach={panel} />
            {saveFailedMessage}
            <ActivateButton
              label="Activate now"
              hasDepartments={panel.departmentCount > 0}
              isSaving={isSaving}
              onClick={activate}
            />
          </>
        )}
      </Stack>
    );
  }

  // 'unmatched': nothing matched, so the incident team chooses the system
  const options = panel.systems.map((system) => ({ label: system.name, value: system.id }));
  return (
    <Stack space="space.150">
      {noticeMessage}
      <SectionMessage appearance="information">
        <Text>
          {panel.serviceCount === 0
            ? 'This incident has no affected service, so nothing has been activated yet.'
            : "Fallback couldn't match this incident's affected service to a system, so nothing has been activated yet."}
        </Text>
        {!panel.canActivate && <Text>{TEAM_ONLY}</Text>}
      </SectionMessage>
      {panel.canActivate && (
        <>
          <Stack space="space.050">
            <Label labelFor="incident-panel-system">
              Which system is down?
              <RequiredAsterisk />
            </Label>
            <Select
              inputId="incident-panel-system"
              options={options}
              value={options.find((option) => option.value === systemId) ?? null}
              isInvalid={systemError}
              onChange={(option) => {
                setSystemId(option?.value ?? null);
                setSystemError(false);
              }}
            />
            {systemError && <ErrorMessage>Choose which system is down.</ErrorMessage>}
          </Stack>
          {chosen && <Reach reach={chosen} />}
          {chosen && chosen.departmentCount > 0 && (
            <RememberPart serviceCount={panel.serviceCount} system={chosen} remember={remember} setRemember={setRemember} />
          )}
          {saveFailedMessage}
          <ActivateButton
            label="Activate"
            hasDepartments={!chosen || chosen.departmentCount > 0}
            isSaving={isSaving}
            onClick={activate}
          />
        </>
      )}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
