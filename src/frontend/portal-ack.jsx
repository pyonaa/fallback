// Banner in the customer portal (task #32), built for phones first.
// Coordinators and backups see their department and can acknowledge from here;
// everyone else sees what is down. When nothing is active it shows nothing.
// The data comes from src/resolvers/portal.js. It refreshes every 30 seconds.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Box,
  Heading,
  Icon,
  Inline,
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
// The whole banner stops growing at 1280 px on wide screens, like the command board
const contentStyle = xcss({ width: '100%', maxWidth: '1280px' });
// Cards go in pairs, like the board's number tiles. "width: 0" with flexGrow shares a pair's
// row out evenly; when the screen is too narrow for two 280 px cards (a phone), the second
// card wraps onto its own line. A pair never holds more than two, so there are never three in a row.
// 280 px (not 320) so one card still fits inside the navy alert on a 390 px phone.
const cardColumn = { flexGrow: 1, width: '0', minWidth: '280px' };
const whiteCardBase = {
  backgroundColor: 'elevation.surface',
  padding: 'space.200',
  borderRadius: 'radius.xlarge', // about 12 px
};
const whiteCard = xcss(whiteCardBase);
const departmentCard = xcss({ ...whiteCardBase, ...cardColumn });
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
  ...cardColumn,
});
// Round blue circle holding a step's number. The 4 px padding above and below the 16 px-tall
// number fills the 24 px circle exactly, so the number sits in the middle from top to bottom.
const stepNumber = xcss({
  width: '24px',
  height: '24px',
  paddingBlock: 'space.050', // 4 px
  flexShrink: 0, // keeps it round when the step text is long
  borderRadius: 'radius.full',
  backgroundColor: 'color.background.brand.bold',
});
// About 70 characters per line, so long steps stay easy to read on wide screens
const stepText = xcss({ maxWidth: '560px' });
// Thin line between steps
const stepDivider = xcss({ height: '1px', backgroundColor: 'color.border' });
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

// Splits a list into groups of two: [a, b, c] becomes [[a, b], [c]]
const inPairs = (items) => {
  const pairs = [];
  for (let i = 0; i < items.length; i += 2) pairs.push(items.slice(i, i + 2));
  return pairs;
};

// Cards that need action come first: overdue, then waiting, then acknowledged
const STATUS_ORDER = { overdue: 0, waiting: 1, acknowledged: 2 };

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
        {/* label="" tells screen readers to skip the icon, because the text already says it */}
        <Inline space="space.100" alignBlock="center">
          <Icon glyph="phone" label="" size="small" />
          <Text size="small">Questions? Call the incident lead</Text>
        </Inline>
        <Text weight="bold">{`${lead.name}${lead.extension ? ` · ext ${lead.extension}` : ''}`}</Text>
      </Stack>
    </Box>
  );

// ----- Your department -----
// "ack" remembers the last Acknowledge press: { departmentId, state, text }.
// state is 'saving', 'failed' (couldn't save), 'refused' (not allowed) or 'beaten' (someone was first).

// One short line saying who acknowledged, when and how
const AcknowledgedText = ({ department }) => {
  const { acknowledgedBy, acknowledgedHow, acknowledgedTime } = department;
  let text = `${acknowledgedBy} acknowledged at ${acknowledgedTime}.`; // agent or in advance
  if (acknowledgedHow === 'portal') text = `${acknowledgedBy} acknowledged at ${acknowledgedTime} from the portal.`;
  if (acknowledgedHow === 'board') text = `Recorded on the board at ${acknowledgedTime} for ${acknowledgedBy}.`;
  return <Text>{text}</Text>;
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
      heading = `${name}: overdue, backup coordinator please acknowledge`;
      buttonText = `Acknowledge for ${name}`;
    }
  }
  if (status === 'acknowledged') {
    lozenge = <Lozenge appearance="success">Acknowledged</Lozenge>;
    heading = `${name} is on paper`;
  }

  return (
    <Box xcss={departmentCard}>
      <Stack space="space.150">
        <Inline spread="space-between" alignBlock="center" space="space.100">
          <Text size="small" color="color.text.subtle">{`Your department · ${name}`}</Text>
          {lozenge}
        </Inline>
        <Heading as="h3" size="small">
          {heading}
        </Heading>
        {status === 'acknowledged' && <AcknowledgedText department={department} />}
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
      {/* label="" tells screen readers to skip the icon, because the title already says it */}
      <Inline space="space.100" alignBlock="center">
        <Icon glyph="page" label="" />
        <Heading as="h3" size="small">
          {`${department.name}: your paper procedure`}
        </Heading>
      </Inline>
      {department.procedures.length === 0 && <Text>{`No approved procedure found for ${department.name}.`}</Text>}
      {department.procedures.map((procedure) => (
        <Stack key={procedure.systemId} space="space.100">
          <Text weight="bold">
            {`For ${procedure.systemName} · ${procedure.version} · approved ${formatDate(procedure.approvedOn)} by ${procedure.approvedBy}`}
          </Text>
          {/* SAMPLE label first, then the step count, on one row.
              maxWidth="100%" lets the label use the card's full width instead of the usual 200 px. */}
          <Inline space="space.100" alignBlock="center" shouldWrap>
            {procedure.label && (
              <Lozenge isBold maxWidth="100%">
                {procedure.label}
              </Lozenge>
            )}
            <Chip>{`${procedure.steps.length} ${pick(procedure.steps.length, 'step', 'steps')}`}</Chip>
          </Inline>
          {/* Each step: a numbered circle, then the step text, with a thin line between steps */}
          <Stack space="space.100">
            {procedure.steps.map((step, index) => (
              <Stack key={index} space="space.100">
                {index > 0 && <Box xcss={stepDivider} />}
                <Inline space="space.100" alignBlock="start">
                  <Box xcss={stepNumber}>
                    {/* "span" avoids the extra space Jira puts above a paragraph */}
                    <Inline alignInline="center" alignBlock="center">
                      <Text as="span" size="small" weight="bold" color="color.text.inverse">
                        {String(index + 1)}
                      </Text>
                    </Inline>
                  </Box>
                  <Box xcss={stepText}>
                    <Text>{step}</Text>
                  </Box>
                </Inline>
              </Stack>
            ))}
          </Stack>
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
  // Department IDs in the order their cards are shown. A "ref" is remembered between
  // refreshes without redrawing the page. It starts empty and is filled in below.
  const cardOrder = useRef([]);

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

  // Cards keep their places, so nothing jumps under someone's thumb after they acknowledge.
  // On the first load every department is new, so they're sorted: overdue, waiting, acknowledged.
  // After that, departments already shown stay put; one that newly appears goes at the end.
  const currentIds = myDepartments.map((department) => department.id);
  const keptIds = cardOrder.current.filter((id) => currentIds.includes(id));
  const newIds = myDepartments
    .filter((department) => !keptIds.includes(department.id))
    .sort((a, b) => STATUS_ORDER[a.status] - STATUS_ORDER[b.status])
    .map((department) => department.id);
  cardOrder.current = [...keptIds, ...newIds];
  const sortedDepartments = cardOrder.current.map((id) => myDepartments.find((department) => department.id === id));
  const anyAcknowledged = myDepartments.some((department) => department.status === 'acknowledged');

  return (
    <Stack alignInline="center">
      <Box xcss={contentStyle}>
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
                {anyAcknowledged && (
                  <Text color="color.text.inverse">
                    {`Keep using paper until Fallback says ${activation.systemNames} ${pick(activation.systemCount, 'is', 'are')} back.`}
                  </Text>
                )}
              </Stack>
              {myDepartments.length === 0 && <WhatThisMeans banner={banner} />}
              {/* Two cards per row; "stretch" makes the two the same height */}
              {inPairs(sortedDepartments).map((pair) => (
                <Inline key={pair[0].id} space="space.200" alignBlock="stretch" shouldWrap>
                  {pair.map((department) => (
                    <YourDepartment
                      key={department.id}
                      department={department}
                      banner={banner}
                      ack={ack}
                      onAcknowledge={acknowledge}
                      isOneOfSeveral={myDepartments.length > 1}
                    />
                  ))}
                </Inline>
              ))}
            </Stack>
          </Box>
          {inPairs(sortedDepartments).map((pair) => (
            <Inline key={pair[0].id} space="space.200" alignBlock="stretch" shouldWrap>
              {pair.map((department) => (
                <ProcedureCard key={department.id} department={department} lead={banner.incidentLead} />
              ))}
            </Inline>
          ))}
        </Stack>
      </Box>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
