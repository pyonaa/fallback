// Banner in the customer portal (task #32), built for phones first.
// Coordinators and backups see their department and can acknowledge from here;
// everyone else sees what is down. When nothing is active it shows nothing.
// The data comes from src/resolvers/portal.js. It refreshes every 30 seconds.

import React, { useCallback, useEffect, useState } from 'react';
import ForgeReconciler, {
  Box,
  Heading,
  Inline,
  List,
  ListItem,
  LoadingButton,
  Lozenge,
  SectionMessage,
  Stack,
  Text,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

// ----- Styles -----
// xcss describes how a Box looks. Colours and spacing are Atlassian tokens (named design values).

const alertStyle = xcss({
  backgroundColor: 'color.background.brand.boldest', // navy
  padding: 'space.200',
  borderRadius: 'radius.xxlarge', // about 16 px
});
const whiteCard = xcss({
  backgroundColor: 'elevation.surface',
  padding: 'space.200',
  borderRadius: 'radius.xlarge', // about 12 px
});
const pillBase = { paddingInline: 'space.100', paddingBlock: 'space.025', borderRadius: 'radius.full' };
const drillPill = xcss({ ...pillBase, backgroundColor: 'color.background.discovery.bold' });
const livePill = xcss({ ...pillBase, backgroundColor: 'elevation.surface' });
const chipStyle = xcss({ ...pillBase, backgroundColor: 'color.background.accent.blue.subtlest' });
// Procedure cards sit on the white portal page, so they need a border to stand apart
const procedureCard = xcss({
  backgroundColor: 'elevation.surface',
  padding: 'space.200',
  borderRadius: 'radius.xlarge', // about 12 px
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
});
const leadBox = xcss({
  backgroundColor: 'color.background.accent.blue.subtlest',
  padding: 'space.150',
  borderRadius: 'radius.xlarge',
});

// ----- Small pieces -----

// Picks the singular or plural word: "1 department switches" or "4 departments switch"
const pick = (count, one, many) => (count === 1 ? one : many);

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "2026-10-02" becomes "2 Oct 2026", like on the command board. Anything else is shown as saved.
const formatDate = (isoDate) => {
  const [year, month, day] = String(isoDate).split('-');
  const monthName = MONTHS[Number(month) - 1];
  return monthName && day ? `${Number(day)} ${monthName} ${year}` : isoDate;
};

// "46 min", or "3 h 46 min" from 60 minutes on (same as the command board)
const formatMinutes = (minutes) =>
  minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;

// " (ext 3301)", or nothing if no extension is saved
const extensionText = (person) => (person.extension ? ` (ext ${person.extension})` : '');

const StateBadge = ({ isDrill }) => (
  <Box xcss={isDrill ? drillPill : livePill}>
    <Text size="small" weight="bold" color={isDrill ? 'color.text.inverse' : 'color.text'}>
      {isDrill ? 'DRILL' : 'LIVE'}
    </Text>
  </Box>
);

const Chip = ({ children }) => (
  <Inline>
    <Box xcss={chipStyle}>
      <Text size="small" color="color.text.accent.blue.bolder">
        {children}
      </Text>
    </Box>
  </Inline>
);

// "Questions? Call the incident lead". Hidden when the phone tree is empty.
const LeadBox = ({ lead }) =>
  lead && (
    <Box xcss={leadBox}>
      <Stack space="space.050">
        <Text size="small">Questions? Call the incident lead</Text>
        <Text weight="bold">{`${lead.name}${lead.extension ? ` · ext ${lead.extension}` : ''}`}</Text>
      </Stack>
    </Box>
  );

// ----- Your department -----
// "ack" remembers the last Acknowledge press: { departmentId, state, text }.
// state is 'saving', 'failed' (couldn't save), 'refused' (not allowed) or 'beaten' (someone was first).

const AcknowledgedText = ({ department, banner }) => {
  const { name, acknowledgedBy, acknowledgedHow, acknowledgedTime } = department;
  const { systemNames, systemCount } = banner.activation;
  const keepUsing = `Keep using paper until Fallback says ${systemNames} ${pick(systemCount, 'is', 'are')} back.`;
  let text = `${acknowledgedBy} acknowledged at ${acknowledgedTime}.`; // agent or in advance
  if (acknowledgedHow === 'portal') text = `${acknowledgedBy} acknowledged at ${acknowledgedTime} from the portal.`;
  if (acknowledgedHow === 'board') {
    text = `${name}'s acknowledgement was recorded on the board at ${acknowledgedTime} for ${acknowledgedBy}.`;
  }
  return <Text>{`${text} ${keepUsing}`}</Text>;
};

// isOneOfSeveral: this person has more than one department, so buttons say which one
const YourDepartment = ({ department, banner, ack, onAcknowledge, isOneOfSeveral }) => {
  const { name, status, role, coordinator } = department;
  const result = ack?.departmentId === department.id ? ack : null;
  const lead = banner.incidentLead;
  const failedText =
    "Couldn't save your acknowledgement. Your phone may have lost signal. Try again" +
    (lead?.extension ? `, or call the incident lead at ext ${lead.extension}.` : '.');

  let lozenge = <Lozenge>Waiting</Lozenge>;
  let heading = `${name}: switch to paper now`;
  let buttonText = isOneOfSeveral ? `Acknowledge for ${name}` : 'Acknowledge';
  if (status === 'overdue') {
    lozenge = <Lozenge appearance="removed">Overdue</Lozenge>;
    heading = `${name}: overdue, please acknowledge now`;
    if (role === 'backup') {
      heading = 'Overdue: backup coordinator, please acknowledge';
      buttonText = `Acknowledge for ${name}`;
    }
  }
  if (status === 'acknowledged') {
    lozenge = <Lozenge appearance="success">Acknowledged</Lozenge>;
    heading = `${name} is on paper`;
  }

  return (
    <Box xcss={whiteCard}>
      <Stack space="space.150">
        <Inline spread="space-between" alignBlock="center" space="space.100">
          <Text size="small" color="color.text.subtle">{`Your department · ${name}`}</Text>
          {lozenge}
        </Inline>
        <Heading as="h3" size="small">
          {heading}
        </Heading>
        {status === 'acknowledged' && <AcknowledgedText department={department} banner={banner} />}
        {status === 'overdue' && role === 'backup' && (
          <Text>{`${coordinator.name}${extensionText(coordinator)} hasn't acknowledged. You're ${name}'s backup.`}</Text>
        )}
        {status === 'waiting' && <Chip>{`Acknowledge by ${banner.deadlineTime} · ${banner.minutesLeft} min left`}</Chip>}
        {status === 'overdue' && <Chip>{`Was due at ${banner.deadlineTime} · ${formatMinutes(banner.minutesLate)} late`}</Chip>}
        {result?.state === 'failed' && (
          <SectionMessage appearance="error">
            <Text>{failedText}</Text>
          </SectionMessage>
        )}
        {result?.state === 'refused' && (
          <SectionMessage appearance="error">
            <Text>{result.text}</Text>
          </SectionMessage>
        )}
        {result?.state === 'beaten' && (
          <SectionMessage appearance="information">
            <Text>{result.text}</Text>
          </SectionMessage>
        )}
        {status !== 'acknowledged' && (
          <Stack space="space.050">
            {/* Full width for thumbs. While saving it shows a spinner and can't be pressed again. */}
            <LoadingButton
              appearance="primary"
              shouldFitContainer
              isLoading={result?.state === 'saving'}
              onClick={() => onAcknowledge(department.id)}
            >
              {result?.state === 'failed' ? 'Try again' : buttonText}
            </LoadingButton>
            {status === 'waiting' && (
              <Text size="small" color="color.text.subtle">
                {`Tells the incident team ${name} is on paper.`}
              </Text>
            )}
          </Stack>
        )}
      </Stack>
    </Box>
  );
};

const ProcedureCard = ({ department, lead }) => (
  <Box xcss={procedureCard}>
    <Stack space="space.200">
      <Heading as="h3" size="small">
        {`${department.name}: your paper procedure`}
      </Heading>
      {department.procedures.length === 0 && <Text>{`No approved procedure found for ${department.name}.`}</Text>}
      {department.procedures.map((procedure) => (
        <Stack key={procedure.systemId} space="space.100">
          <Text weight="bold">
            {`${procedure.title} · ${procedure.version} · approved ${formatDate(procedure.approvedOn)} by ${procedure.approvedBy}`}
          </Text>
          {/* maxWidth="100%" lets the label use the card's full width instead of the usual 200 px */}
          {procedure.label && (
            <Inline>
              <Lozenge isBold maxWidth="100%">
                {procedure.label}
              </Lozenge>
            </Inline>
          )}
          <List type="ordered">
            {procedure.steps.map((step, index) => (
              <ListItem key={index}>{step}</ListItem>
            ))}
          </List>
        </Stack>
      ))}
      <LeadBox lead={lead} />
    </Stack>
  </Box>
);

// For everyone who isn't a coordinator or backup of an active department
const WhatThisMeans = ({ banner }) => (
  <Box xcss={whiteCard}>
    <Stack space="space.150">
      <Heading as="h3" size="small">
        What this means for you
      </Heading>
      <Text>{`${banner.departmentNames} ${pick(banner.departmentCount, 'is', 'are')} switching to paper.`}</Text>
      <Text>Your department's coordinator will tell you what to do.</Text>
      <LeadBox lead={banner.incidentLead} />
    </Stack>
  </Box>
);

// ----- The banner -----

const App = () => {
  const [banner, setBanner] = useState(null); // the last data that loaded, or null
  const [ack, setAck] = useState(null); // the last Acknowledge press and its result

  // "invoke" calls getPortalBanner in src/resolvers/portal.js.
  // If a refresh fails, the last good data stays on screen.
  const load = useCallback(
    () =>
      invoke('getPortalBanner')
        .then(setBanner)
        .catch((error) => console.error("Couldn't load the Fallback banner:", error)),
    []
  );

  useEffect(() => {
    load();
    const timer = setInterval(load, 30 * 1000); // every 30 seconds
    return () => clearInterval(timer); // stop refreshing when the page closes
  }, [load]);

  const acknowledge = async (departmentId) => {
    setAck({ departmentId, state: 'saving' });
    try {
      const result = await invoke('acknowledgeFromPortal', { activationId: banner.activation.id, departmentId });
      // Reload first, so the button only comes back once the card shows the new state
      await load();
      if (result.error) {
        setAck({ departmentId, state: 'refused', text: result.error });
      } else if (result.alreadyAcknowledged) {
        const { by, time } = result.alreadyAcknowledged;
        setAck({ departmentId, state: 'beaten', text: `${by} acknowledged at ${time}, just before you. Nothing else to do.` });
      } else {
        setAck(null);
      }
    } catch (error) {
      console.error("Couldn't save the acknowledgement:", error);
      setAck({ departmentId, state: 'failed' });
    }
  };

  // Nothing active, or the first load hasn't worked yet: show nothing at all
  if (!banner?.activation) return null;

  const { activation, myDepartments } = banner;
  const switching = `${banner.departmentCount} ${pick(banner.departmentCount, 'department switches', 'departments switch')} to paper`;
  let subtitle = `Since ${activation.startedTime} · ${switching}`;
  if (activation.type === 'drill') subtitle = `Drill started ${activation.startedTime} · ${switching}`;
  else if (activation.incidentKey) subtitle = `Incident ${activation.incidentKey} · since ${activation.startedTime} · ${switching}`;

  return (
    <Stack space="space.200">
      <Box xcss={alertStyle}>
        <Stack space="space.200">
          <Inline space="space.100" alignBlock="center">
            <StateBadge isDrill={activation.type === 'drill'} />
            <Text weight="bold" color="color.text.inverse">
              Fallback
            </Text>
          </Inline>
          <Stack space="space.050">
            <Heading as="h2" size="medium" color="color.text.inverse">
              {`${activation.systemNames} ${pick(activation.systemCount, 'is', 'are')} down`}
            </Heading>
            <Text color="color.text.inverse">{subtitle}</Text>
          </Stack>
          {myDepartments.length === 0 && <WhatThisMeans banner={banner} />}
          {myDepartments.map((department) => (
            <YourDepartment
              key={department.id}
              department={department}
              banner={banner}
              ack={ack}
              onAcknowledge={acknowledge}
              isOneOfSeveral={myDepartments.length > 1}
            />
          ))}
        </Stack>
      </Box>
      {myDepartments.map((department) => (
        <ProcedureCard key={department.id} department={department} lead={banner.incidentLead} />
      ))}
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
