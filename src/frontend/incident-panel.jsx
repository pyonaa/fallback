// Incident panel (task #26): shown on Jira incidents.
// Step 2: while the incident has no downtime yet, the incident team can start one here,
// choosing the system by hand when Fallback can't match the incident's affected service.
// Step 3: once the downtime has started, it shows how it is going (live, recovering or closed)
// and refreshes every 30 seconds, like the command board.
// Step 4: while it is live, the incident team can stand a department down and activate it again.
// The data comes from src/resolvers/incidentPanel.js.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Box,
  Button,
  Checkbox,
  DynamicTable,
  ErrorMessage,
  Inline,
  Label,
  LoadingButton,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  ProgressBar,
  RequiredAsterisk,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  User,
  xcss,
} from '@forge/react';
import { invoke, router } from '@forge/bridge';

// "1 department" or "4 departments"
const countText = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// "is" for one system, "are" for several: "Lab orders and Radiology are down"
const isAre = (systemCount) => (systemCount === 1 ? 'is' : 'are');

const TEAM_ONLY = 'The incident team or a Jira admin can start the downtime here.';

// ----- Styles -----
// xcss describes how a Box looks. Colours and spacing are Atlassian tokens (named design values).

// Navy strip at the top of a started downtime, like the command board's banner
const stripStyle = xcss({
  backgroundColor: 'color.background.brand.boldest',
  padding: 'space.200',
  borderRadius: 'radius.xlarge', // about 12 px
});
// Small rounded labels in the strip: a white LIVE, a light-blue RECOVERING and a grey CLOSED
const pillBase = { paddingInline: 'space.100', paddingBlock: 'space.025', borderRadius: 'radius.full' };
const livePill = xcss({ ...pillBase, backgroundColor: 'elevation.surface' });
const recoveringPill = xcss({ ...pillBase, backgroundColor: 'color.background.accent.blue.subtler' });
const closedPill = xcss({ ...pillBase, backgroundColor: 'color.background.accent.gray.subtler' });
// On a narrow screen the table scrolls sideways instead of sticking out
const tableScroll = xcss({ overflow: 'auto' });

// ----- A started downtime (step 3) -----

// The command board's key in manifest.yml (jira:globalPage)
const COMMAND_BOARD_KEY = 'fallback-hello-world-global-page';

const OpenBoardButton = () => (
  <Button
    onClick={() =>
      router
        .navigate({ target: 'module', moduleKey: COMMAND_BOARD_KEY })
        .catch((error) => console.error("Couldn't open the command board:", error))
    }
  >
    Open command board
  </Button>
);

// A pill's text uses the normal dark text colour
const Pill = ({ style, children }) => (
  <Box xcss={style}>
    <Text size="small" weight="bold">
      {children}
    </Text>
  </Box>
);

// The navy strip: the pills on their own row, the title under them, and an optional line under that
const Strip = ({ pills, title, detail }) => (
  <Box xcss={stripStyle}>
    <Stack space="space.100">
      <Inline space="space.100" alignBlock="center" shouldWrap>
        {pills}
      </Inline>
      <Text weight="bold" color="color.text.inverse">
        {title}
      </Text>
      {detail && (
        <Text size="small" color="color.text.inverse">
          {detail}
        </Text>
      )}
    </Stack>
  </Box>
);

// The status of each department in the live table (Lozenge shows it in capitals)
const STATUS_LOZENGE = {
  overdue: { appearance: 'removed', text: 'Overdue' },
  waiting: { appearance: 'default', text: 'Waiting' },
  acknowledged: { appearance: 'success', text: 'Acknowledged' },
  'stood down': { appearance: 'default', text: 'Stood down' },
};

const LIVE_HEAD_CELLS = [
  { key: 'department', content: 'Department' },
  { key: 'status', content: 'Status' },
  { key: 'who', content: 'Who and when' },
];

// "Stood down at 10:50 by" and the person's name (UI Kit's User component), or the plain text
const WhoAndWhen = ({ department }) => {
  if (!department.stoodDownText) return <Text>{department.whoAndWhen}</Text>;
  return (
    <Inline space="space.050" alignBlock="center" shouldWrap>
      <Text color="color.text.subtle">{department.stoodDownText}</Text>
      {department.stoodDownByAccountId && <User accountId={department.stoodDownByAccountId} />}
    </Inline>
  );
};

// The last column: "Stand down", or "Activate again" on a stood-down row.
// While one is saving, it shows a spinner and the others are turned off.
const ChangeButton = ({ department, changingId, onPress }) => {
  const isStoodDown = department.status === 'stood down';
  return (
    <LoadingButton
      appearance={isStoodDown ? 'default' : 'subtle'}
      isLoading={changingId === department.id}
      isDisabled={changingId !== null && changingId !== department.id}
      onClick={() => onPress(department)}
    >
      {isStoodDown ? 'Activate again' : 'Stand down'}
    </LoadingButton>
  );
};

// Asks first before the last department still on paper is stood down
const ConfirmLastDialog = ({ onKeep, onStandDown }) => (
  <Modal width="small" onClose={onKeep}>
    <ModalHeader>
      <ModalTitle>Stand down the last department?</ModalTitle>
    </ModalHeader>
    <ModalBody>
      <Text>
        No department will be on paper any more. The downtime stays open until the incident is resolved. You can undo
        this with Activate again.
      </Text>
    </ModalBody>
    <ModalFooter>
      <Button appearance="subtle" onClick={onKeep}>
        Keep it active
      </Button>
      <Button appearance="primary" onClick={onStandDown}>
        Stand down
      </Button>
    </ModalFooter>
  </Modal>
);

// The downtime is running: who has switched to paper, who is late and who still has time.
// change: { changingId, error, confirmId, onPress, onKeep, onConfirm } (see App)
const LiveView = ({ panel, notice, change }) => {
  const how = panel.isPicked ? 'Chosen by the incident team' : 'Matched from Affected services';
  // The button column has no title and only shows for people who may stand departments down
  const head = {
    cells: panel.canChange ? [...LIVE_HEAD_CELLS, { key: 'change', content: '' }] : LIVE_HEAD_CELLS,
  };
  const rows = panel.departments.map((department) => {
    const lozenge = STATUS_LOZENGE[department.status];
    const cells = [
      { key: 'department', content: department.name },
      { key: 'status', content: <Lozenge appearance={lozenge.appearance}>{lozenge.text}</Lozenge> },
      { key: 'who', content: <WhoAndWhen department={department} /> },
    ];
    if (panel.canChange) {
      cells.push({
        key: 'change',
        content: <ChangeButton department={department} changingId={change.changingId} onPress={change.onPress} />,
      });
    }
    return { key: department.id, cells };
  });
  const anyStoodDown = panel.departments.some((department) => department.status === 'stood down');

  return (
    <Stack space="space.150">
      {notice}
      <Strip
        pills={<Pill style={livePill}>LIVE</Pill>}
        title={`${panel.systemNames} ${isAre(panel.systemCount)} down · ${countText(panel.onPaperCount, 'department')} on paper`}
        detail={`${how} · since ${panel.startedTime} · deadline ${panel.deadlineTime}`}
      />
      {/* Why the last Stand down or Activate again didn't work. The table stays as it was. */}
      {change.error && (
        <SectionMessage appearance="error">
          <Text>{change.error}</Text>
        </SectionMessage>
      )}
      <Box xcss={tableScroll}>
        <DynamicTable head={head} rows={rows} emptyView={<Text>No departments.</Text>} />
      </Box>
      {anyStoodDown && (
        <Text size="small" color="color.text.subtle">
          Stood-down departments get no back-entry task. Activate again brings them back into the downtime.
        </Text>
      )}
      <Stack alignInline="start">
        <OpenBoardButton />
      </Stack>
      <ModalTransition>
        {change.confirmId && <ConfirmLastDialog onKeep={change.onKeep} onStandDown={change.onConfirm} />}
      </ModalTransition>
    </Stack>
  );
};

const RECOVERY_HEAD = {
  cells: [
    { key: 'department', content: 'Department' },
    { key: 'forms', content: 'Forms entered' },
  ],
};

// "32 of 40" with a progress bar, "Not started", or "Done 12:30". Counts only, never patient details.
const FormsEntered = ({ task }) => {
  if (task.doneTime) return <Text>{`Done ${task.doneTime}`}</Text>;
  if (task.formsTotal === null) return <Text>Not started</Text>;
  return (
    <Stack space="space.050">
      <Text>{`${task.formsEntered} of ${task.formsTotal}`}</Text>
      {/* 0 of 0 counts as done, so formsTotal is never 0 here */}
      <ProgressBar value={task.formsEntered / task.formsTotal} ariaLabel={`${task.name}: forms entered`} />
    </Stack>
  );
};

// The incident is resolved: each department is entering its paper forms into the system
const RecoveringView = ({ panel, notice }) => {
  const rows = panel.tasks.map((task) => ({
    key: task.id,
    cells: [
      {
        key: 'department',
        content: (
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Text>{task.name}</Text>
            {task.neverAcknowledged && <Lozenge appearance="removed">Never acknowledged</Lozenge>}
          </Inline>
        ),
      },
      { key: 'forms', content: <FormsEntered task={task} /> },
    ],
  }));
  return (
    <Stack space="space.150">
      {notice}
      <Strip
        pills={
          <>
            <Pill style={livePill}>LIVE</Pill>
            <Pill style={recoveringPill}>RECOVERING</Pill>
          </>
        }
        title={`${panel.systemNames} ${isAre(panel.systemCount)} back · back-entry in progress`}
        detail={[`Incident resolved ${panel.endedTime}`, panel.timeLeftText].filter(Boolean).join(' · ')}
      />
      <Box xcss={tableScroll}>
        <DynamicTable head={RECOVERY_HEAD} rows={rows} emptyView={<Text>No back-entry tasks.</Text>} />
      </Box>
      <Stack space="space.100" alignInline="start">
        <Text>Log counts on the command board.</Text>
        <OpenBoardButton />
      </Stack>
    </Stack>
  );
};

// Every department has finished back-entry (or was stood down), so only the strip is left
const ClosedView = ({ panel, notice }) => {
  let finished = `all ${panel.finishedCount} departments finished back-entry`;
  if (panel.finishedCount === 0) finished = 'every department was stood down';
  else if (panel.finishedCount === 1) finished = '1 department finished back-entry';
  return (
    <Stack space="space.150">
      {notice}
      <Strip
        pills={<Pill style={closedPill}>CLOSED</Pill>}
        title={`${panel.systemNames} downtime closed`}
        detail={`Closed ${panel.closedTime} · ${finished}`}
      />
    </Stack>
  );
};

// ----- Before a downtime has started (step 2) -----

// "This will activate 4 departments: Emergency, ICU, Laboratory and Ward 3B."
const ReachLine = ({ reach }) => (
  <Text>{`This will activate ${countText(reach.departmentCount, 'department')}: ${reach.departmentNames}.`}</Text>
);

// The departments that will be activated, or a message when there are none
const Reach = ({ reach }) =>
  reach.departmentCount > 0 ? (
    <ReachLine reach={reach} />
  ) : (
    <SectionMessage appearance="information">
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
  // What Activate just started: { systemNames, systemCount, departmentCount }, or null.
  // Its one-line message shows until the next refresh if the loaded list is still missing departments.
  const [justActivated, setJustActivated] = useState(null);
  const [changingId, setChangingId] = useState(null); // the department whose Stand down or Activate again is saving
  const [changeError, setChangeError] = useState(null); // why the last Stand down or Activate again didn't work
  const [confirmId, setConfirmId] = useState(null); // the last department on paper, while "Stand down the last…?" is open
  // A "ref" is remembered between redraws without causing one.
  // isSavingNow lets the 30-second timer see whether something is saving right now.
  const isSavingNow = useRef(false);
  // Counts the loads, so an older answer that arrives after a newer one is ignored
  const loadCount = useRef(0);

  // "invoke" calls getPanel in src/resolvers/incidentPanel.js.
  // Gives back true when this load's data is now showing. If it fails, the last data stays on screen,
  // with a warning above it.
  const load = useCallback(() => {
    loadCount.current += 1;
    const thisLoad = loadCount.current;
    return invoke('getPanel')
      .then((result) => {
        if (thisLoad !== loadCount.current) return false; // a newer load has started since
        setPanel(result);
        setLoadFailed(false);
        return true;
      })
      .catch((error) => {
        if (thisLoad !== loadCount.current) return false;
        console.error("Couldn't load the incident panel:", error);
        setLoadFailed(true);
        return false;
      });
  }, []);

  useEffect(() => {
    load();
    const timer = setInterval(() => {
      if (isSavingNow.current) return; // no refresh while something is saving
      // The one-line message after Activate only lasts until this refresh
      load().then((loaded) => loaded && setJustActivated(null));
    }, 30 * 1000); // every 30 seconds
    return () => clearInterval(timer); // stop refreshing when the panel closes
  }, [load]);

  // Turns "saving" on or off, both for the button and for the timer
  const setSaving = (saving) => {
    isSavingNow.current = saving;
    setIsSaving(saving);
  };

  const chosen = panel?.systems?.find((system) => system.id === systemId);
  // The checkbox only counts when it is on screen
  const showsCheckbox = panel?.serviceCount === 1 && chosen && !chosen.isLinked;

  // Presses Activate. For "Activate now" no system is sent: the backend matches the services itself.
  const activate = async () => {
    if (panel.state === 'unmatched' && !chosen) {
      setSystemError(true);
      return;
    }
    setSaving(true);
    setSaveFailed(false);
    setNotice(null);
    try {
      // "invoke" calls activate in src/resolvers/incidentPanel.js
      const result = await invoke('activate', {
        systemId: panel.state === 'unmatched' ? chosen.id : null,
        remember: Boolean(showsCheckbox && remember),
      });
      if (result.ok) {
        const { systemNames, systemCount, departmentCount } = result;
        setJustActivated({ systemNames, systemCount, departmentCount });
        if (result.rememberProblem) setNotice({ appearance: 'information', text: result.rememberProblem });
        await load(); // the full view
      } else if (result.alreadyStarted) {
        setNotice({ appearance: 'information', text: 'This downtime was already started just now.' });
        await load();
      } else {
        // Something changed, so show the panel as it is now, with the reason above it
        setNotice({ appearance: result.isInformation ? 'information' : 'error', text: result.error });
        await load();
      }
    } catch (error) {
      console.error("Couldn't activate:", error);
      setSaveFailed(true); // the choices stay as they are, so "Try again" sends them again
    }
    setSaving(false);
  };

  // Saves Stand down ('standDown') or Activate again ('activateAgain') for one department, then reloads.
  // If it doesn't work, the reason shows above the table and the table stays as it was.
  const changeDepartment = async (action, departmentId) => {
    setConfirmId(null);
    setChangingId(departmentId);
    setChangeError(null);
    setSaving(true);
    try {
      // "invoke" calls standDown or activateAgain in src/resolvers/incidentPanel.js
      const result = await invoke(action, { departmentId });
      if (result.error) setChangeError(result.error);
      await load();
    } catch (error) {
      console.error(`Couldn't ${action}:`, error);
      setChangeError("Couldn't save. Check your connection and try again.");
    }
    setChangingId(null);
    setSaving(false);
  };

  // A press on a row's button. Stand down happens straight away, because it can be undone,
  // except for the last department still on paper: that one asks first.
  const pressChange = (department) => {
    if (department.status === 'stood down') changeDepartment('activateAgain', department.id);
    else if (panel.onPaperCount === 1) setConfirmId(department.id);
    else changeDepartment('standDown', department.id);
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

  // Shown at the top of the panel: a warning while refreshing doesn't work, and the message about the last Activate
  const noticeMessage = (
    <>
      {loadFailed && (
        <SectionMessage appearance="warning">
          <Text>Couldn't refresh, so this may be out of date. Trying again every 30 seconds.</Text>
        </SectionMessage>
      )}
      {notice && (
        <SectionMessage appearance={notice.appearance}>
          <Text>{notice.text}</Text>
        </SectionMessage>
      )}
    </>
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

  // Right after Activate: if the full view hasn't loaded, or its list is still missing departments
  // (a list can be a moment out of date), the one-line message shows until the next refresh
  const isStarted = ['live', 'recovering', 'closed'].includes(panel.state);
  if (
    justActivated &&
    (!isStarted || (panel.state === 'live' && panel.departments.length < justActivated.departmentCount))
  ) {
    const { systemNames, systemCount, departmentCount } = justActivated;
    const were = departmentCount === 1 ? 'was' : 'were';
    return (
      <Stack space="space.150">
        {noticeMessage}
        <Text>{`${systemNames} ${isAre(systemCount)} down. ${countText(departmentCount, 'department')} ${were} activated.`}</Text>
      </Stack>
    );
  }

  // Everyone who can see the incident sees these, not only the incident team
  if (panel.state === 'live') {
    const change = {
      changingId,
      error: changeError,
      confirmId,
      onPress: pressChange,
      onKeep: () => setConfirmId(null),
      onConfirm: () => changeDepartment('standDown', confirmId),
    };
    return <LiveView panel={panel} notice={noticeMessage} change={change} />;
  }
  if (panel.state === 'recovering') return <RecoveringView panel={panel} notice={noticeMessage} />;
  if (panel.state === 'closed') return <ClosedView panel={panel} notice={noticeMessage} />;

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
      {panel.canActivate && panel.systems.length === 0 && (
        <Text>No systems are set up in Fallback yet. Add them in Fallback setup first.</Text>
      )}
      {panel.canActivate && panel.systems.length > 0 && (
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
