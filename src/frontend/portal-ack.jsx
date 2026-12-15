// Banner in the customer portal (task #32), built for phones first.
// Coordinators and backups see their departments and can acknowledge from here;
// everyone else sees what is down. When nothing is active it shows nothing.
// The data comes from src/resolvers/portal.js. It refreshes every 30 seconds.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  ErrorMessage,
  Heading,
  Icon,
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
  SectionMessage,
  Stack,
  Text,
  Textfield,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

// ----- Styles -----
// xcss describes how a Box looks. Colours and spacing are Atlassian tokens (named design values).

// The whole banner stops growing at 1280 px on wide screens, like the command board
const contentStyle = xcss({ width: '100%', maxWidth: '1280px' });
// White card with a thin grey edge, so it stands apart from the white portal page
const borderedCard = {
  backgroundColor: 'elevation.surface',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
};
const headerCard = xcss({ ...borderedCard, padding: 'space.300', borderRadius: 'radius.xlarge' }); // about 12 px corners
// Cards go in pairs, like the board's number tiles. Below 480 px (a phone) each card takes the
// full width, so the second one wraps onto its own line and nothing is wider than the screen.
// From 480 px, "width: 0" with flexGrow shares a pair's row out evenly; when there isn't room for
// two 280 px cards, the second still wraps. A pair never holds more than two, so never three in a row.
const cardColumn = {
  flexGrow: 1,
  width: '100%',
  '@media (min-width: 30rem)': { width: '0', minWidth: '280px' },
};
// The "What this means for you" card, with a grey edge so it shows on the white page
const whiteCard = xcss({ ...borderedCard, padding: 'space.200', borderRadius: 'radius.xlarge' }); // about 12 px corners
const pillBase = { paddingInline: 'space.100', paddingBlock: 'space.025', borderRadius: 'radius.full' };
const drillPill = xcss({ ...pillBase, backgroundColor: 'color.background.discovery.bold' });
const livePill = xcss({ ...pillBase, backgroundColor: 'color.background.neutral.bold' });
const chipStyle = xcss({ ...pillBase, backgroundColor: 'color.background.accent.blue.subtlest' });
const blueBox = xcss({
  backgroundColor: 'color.background.accent.blue.subtlest',
  padding: 'space.150',
  borderRadius: 'radius.xlarge',
});

// Status tiles: three in one row on every screen. They share the row evenly, and on a
// phone (narrower than 480 px) they get less padding so they fit.
const tileBase = {
  flexGrow: 1,
  width: '0',
  minWidth: '0',
  padding: 'space.100',
  borderRadius: 'radius.xlarge',
  '@media (min-width: 30rem)': { padding: 'space.200' },
};
const overdueTile = xcss({ ...tileBase, backgroundColor: 'color.background.accent.red.subtlest' });
const waitingTile = xcss({ ...tileBase, backgroundColor: 'color.background.accent.blue.subtlest' });
const onPaperTile = xcss({ ...tileBase, backgroundColor: 'color.background.success' }); // same green as the ON PAPER Lozenge
// The tile number is shown at one of two sizes: smaller on a phone, largest from 480 px.
// The hidden one is also skipped by screen readers, so the number is only read once.
const phoneOnly = xcss({ '@media (min-width: 30rem)': { display: 'none' } });
const widerOnly = xcss({ display: 'none', '@media (min-width: 30rem)': { display: 'block' } });

// Featured card for a department that still needs acknowledging: a 2 px red edge when overdue
const featuredBase = { ...borderedCard, ...cardColumn, padding: 'space.200', borderRadius: 'radius.xlarge' };
const overdueCard = xcss({ ...featuredBase, borderWidth: 'border.width.selected', borderColor: 'color.border.danger' });
const waitingCard = xcss(featuredBase);
// Small card for a department that is on paper
const onPaperCard = xcss({ ...borderedCard, ...cardColumn, padding: 'space.200', borderRadius: 'radius.xlarge' });

// Initials squares. The padding above and below the text fills the square exactly:
// 24 + 24 px line + 24 = 72 px, and 12 + 20 px line + 12 = 44 px.
// minWidth stops them being squeezed narrower on small phones, so they stay square.
const bigInitials = xcss({
  width: '72px',
  minWidth: '72px',
  height: '72px',
  paddingBlock: 'space.300',
  borderRadius: 'radius.xlarge',
  backgroundColor: 'color.background.accent.red.subtlest',
});
const smallInitials = xcss({
  width: '44px',
  minWidth: '44px',
  height: '44px',
  paddingBlock: 'space.150',
  borderRadius: 'radius.large',
  backgroundColor: 'color.background.success', // same green as the On paper tile and the ON PAPER Lozenge
});
// Takes up the rest of the row next to an initials square
const fillRest = xcss({ flexGrow: 1, minWidth: '0' });
// Grey strip with the procedure, backup and due time
const infoStrip = xcss({
  backgroundColor: 'elevation.surface.sunken',
  padding: 'space.150',
  borderRadius: 'radius.large',
});
// The two buttons share the row on wide cards; on a phone each wraps onto its own full-width line
const buttonColumn = xcss({ flexGrow: 1, width: '0', minWidth: '160px' });

// Round blue circle holding a step's number. The 4 px padding above and below the 16 px-tall
// number fills the 24 px circle exactly, so the number sits in the middle from top to bottom.
const stepNumber = xcss({
  width: '24px',
  minWidth: '24px', // keeps it round when the step text is long
  height: '24px',
  paddingBlock: 'space.050', // 4 px
  borderRadius: 'radius.full',
  backgroundColor: 'color.background.brand.bold',
});
// About 70 characters per line, so long steps stay easy to read on wide screens
const stepText = xcss({ maxWidth: '560px' });
// Thin line between steps
const stepDivider = xcss({ height: '1px', backgroundColor: 'color.border' });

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

// Short letters for a department's square:
// a short all-caps name stays as it is (ICU), two or more words use the first letters
// of the first two words (Ward 3B → W3), and one word uses its first two letters (Emergency → EM)
const initials = (name) => {
  const words = name.trim().split(/\s+/);
  if (words.length === 1 && name.length <= 4 && name === name.toUpperCase()) return name;
  if (words.length >= 2) return (words[0][0] + words[1][0]).toUpperCase();
  return name.slice(0, 2).toUpperCase();
};

// Cards that need action come first: overdue, then waiting, then acknowledged
const STATUS_ORDER = { overdue: 0, waiting: 1, acknowledged: 2 };

// " (ext 3301)", or nothing if no extension is saved
const extensionText = (person) => (person.extension ? ` (ext ${person.extension})` : '');
// "Miguel Soriano · ext 3302", or just the name if no extension is saved
const nameAndExtension = (person) => `${person.name}${person.extension ? ` · ext ${person.extension}` : ''}`;

// "6 steps · v2" for the department's first procedure. The Modal shows all of them.
const procedureSummary = (department) => {
  const first = department.procedures[0];
  if (!first) return 'None found';
  return `${first.steps.length} ${pick(first.steps.length, 'step', 'steps')} · ${first.version}`;
};

const StateBadge = ({ isDrill }) => (
  <Box xcss={isDrill ? drillPill : livePill}>
    <Text size="small" weight="bold" color="color.text.inverse">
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
    <Box xcss={blueBox}>
      <Stack space="space.050">
        {/* label="" tells screen readers to skip the icon, because the text already says it */}
        <Inline space="space.100" alignBlock="center">
          <Icon glyph="phone" label="" size="small" />
          <Text size="small">Questions? Call the incident lead</Text>
        </Inline>
        <Text weight="bold">{nameAndExtension(lead)}</Text>
      </Stack>
    </Box>
  );

// Section heading with a count, e.g. "Needs you now  2"
const SectionHeading = ({ title, count, badgeAppearance }) => (
  <Inline space="space.100" alignBlock="center">
    <Heading as="h3" size="small">
      {title}
    </Heading>
    <Badge appearance={badgeAppearance}>{count}</Badge>
  </Inline>
);

// A department's letters in a coloured square
const InitialsTile = ({ name, style, color, size }) => (
  <Box xcss={style}>
    {/* "span" avoids the extra space Jira puts above a paragraph */}
    <Inline alignInline="center">
      <Text as="span" size={size} weight="bold" color={color}>
        {initials(name)}
      </Text>
    </Inline>
  </Box>
);

// ----- Header -----

const HeaderCard = ({ activation, subtitle, lead }) => (
  <Box xcss={headerCard}>
    <Inline spread="space-between" alignBlock="start" space="space.200" shouldWrap>
      <Stack space="space.050">
        <Inline space="space.100" alignBlock="center">
          <StateBadge isDrill={activation.type === 'drill'} />
          <Text weight="bold">Fallback</Text>
        </Inline>
        <Heading as="h2" size="medium">
          {`${activation.systemNames} ${pick(activation.systemCount, 'is', 'are')} down`}
        </Heading>
        <Text color="color.text.subtle">{subtitle}</Text>
      </Stack>
      {lead && (
        <Box xcss={blueBox}>
          <Inline space="space.100" alignBlock="center">
            <Icon glyph="phone" label="" size="small" color="color.icon.accent.blue" />
            <Text color="color.text.accent.blue.bolder">{`Questions? ${nameAndExtension(lead)}`}</Text>
          </Inline>
        </Box>
      )}
    </Inline>
  </Box>
);

// ----- Status tiles -----

const StatusTile = ({ style, color, label, value, emptyText }) => (
  <Box xcss={style}>
    <Stack space="space.050">
      <Text weight="bold" color={color}>
        {label}
      </Text>
      {/* "span" so the number isn't listed as a page heading */}
      <Box xcss={phoneOnly}>
        <Heading as="span" size="medium">
          {value}
        </Heading>
      </Box>
      <Box xcss={widerOnly}>
        <Heading as="span" size="xxlarge">
          {value}
        </Heading>
      </Box>
      {emptyText && (
        <Text size="small" color={color}>
          {emptyText}
        </Text>
      )}
    </Stack>
  </Box>
);

// Counts only the viewer's own departments
const StatusTiles = ({ myDepartments }) => {
  const count = (status) => myDepartments.filter((department) => department.status === status).length;
  const overdue = count('overdue');
  const waiting = count('waiting');
  return (
    <Inline space="space.100" alignBlock="stretch">
      <StatusTile
        style={overdueTile}
        color="color.text.danger"
        label="Overdue"
        value={String(overdue)}
        emptyText={overdue === 0 && 'Nobody overdue'}
      />
      <StatusTile
        style={waitingTile}
        color="color.text.accent.blue.bolder"
        label="Waiting"
        value={String(waiting)}
        emptyText={waiting === 0 && 'Nobody still waiting'}
      />
      <StatusTile
        style={onPaperTile}
        color="color.text.success"
        label="On paper"
        value={`${count('acknowledged')} of ${myDepartments.length}`}
      />
    </Inline>
  );
};

// ----- Acknowledge messages -----
// "ack" remembers the last Acknowledge press: { departmentId, state, text }.
// state is 'saving', 'failed' (couldn't save), 'refused' (not allowed) or 'beaten' (someone was first).

const AckMessage = ({ result, lead }) => {
  if (result?.state === 'failed') {
    const text =
      "Couldn't save your acknowledgement. Your phone may have lost signal. Try again" +
      (lead?.extension ? `, or call the incident lead at ext ${lead.extension}.` : '.');
    return (
      <SectionMessage appearance="error">
        <Text>{text}</Text>
      </SectionMessage>
    );
  }
  if (result?.state === 'refused') {
    return (
      <SectionMessage appearance="error">
        <Text>{result.text}</Text>
      </SectionMessage>
    );
  }
  if (result?.state === 'beaten') {
    return (
      <SectionMessage appearance="information">
        <Text>{result.text}</Text>
      </SectionMessage>
    );
  }
  return null;
};

// ----- Needs you now -----

// The one line under the department's name
const featuredLine = (department, banner) => {
  const { name, status, role, coordinator, backup, escalatedTime } = department;
  if (role === 'backup') return `${coordinator.name}${extensionText(coordinator)} hasn't acknowledged. You're ${name}'s backup.`;
  if (status === 'waiting') return `Due at ${banner.deadlineTime} · ${formatMinutes(banner.minutesLeft)} left.`;
  if (!backup) return `${name} has no backup, so only you can acknowledge.`;
  if (escalatedTime) return `Was due at ${banner.deadlineTime}. Your backup was asked at ${escalatedTime}.`;
  return `Was due at ${banner.deadlineTime}.`; // the 5-minute check hasn't asked the backup yet
};

// One label and value in the grey strip
const InfoItem = ({ label, value }) => (
  <Stack space="space.025">
    <Text size="small" color="color.text.subtle">
      {label}
    </Text>
    {/* A small Heading, because bold Text doesn't show as bold in the help center.
        "span" so the value isn't listed as a page heading. */}
    <Heading as="span" size="xsmall">
      {value}
    </Heading>
  </Stack>
);

const FeaturedCard = ({ department, banner, result, onAcknowledge, onOpenProcedure }) => {
  const { name, status, role, coordinator, backup } = department;
  const isOverdue = status === 'overdue';
  return (
    <Box xcss={isOverdue ? overdueCard : waitingCard}>
      <Stack space="space.200">
        <Inline space="space.200" alignBlock="start">
          <InitialsTile name={name} style={bigInitials} color="color.text.danger" size="large" />
          <Box xcss={fillRest}>
            <Stack space="space.050">
              <Text size="small" color="color.text.subtle">
                Your department
              </Text>
              <Inline space="space.100" alignBlock="center" shouldWrap>
                <Heading as="h4" size="medium">
                  {name}
                </Heading>
                {isOverdue ? (
                  <Lozenge appearance="removed">{`${formatMinutes(banner.minutesLate).toUpperCase()} LATE`}</Lozenge>
                ) : (
                  <Lozenge appearance="inprogress">{`${formatMinutes(banner.minutesLeft).toUpperCase()} LEFT`}</Lozenge>
                )}
              </Inline>
              <Text>{featuredLine(department, banner)}</Text>
            </Stack>
          </Box>
        </Inline>
        <Box xcss={infoStrip}>
          <Inline space="space.300" rowSpace="space.100" shouldWrap>
            <InfoItem label="Procedure" value={procedureSummary(department)} />
            {/* A backup sees the coordinator here instead of themselves */}
            {role === 'backup' ? (
              <InfoItem label="Coordinator" value={nameAndExtension(coordinator)} />
            ) : (
              <InfoItem label="Backup" value={backup ? nameAndExtension(backup) : 'None set up'} />
            )}
            <InfoItem label="Due" value={banner.deadlineTime} />
          </Inline>
        </Box>
        <AckMessage result={result} lead={banner.incidentLead} />
        <Inline space="space.100" rowSpace="space.100" shouldWrap>
          <Box xcss={buttonColumn}>
            {/* While saving it shows a spinner and can't be pressed again */}
            <LoadingButton
              appearance="primary"
              shouldFitContainer
              isLoading={result?.state === 'saving'}
              onClick={() => onAcknowledge(department.id)}
            >
              {result?.state === 'failed' ? 'Try again' : `Acknowledge for ${name}`}
            </LoadingButton>
          </Box>
          <Box xcss={buttonColumn}>
            <Button shouldFitContainer onClick={() => onOpenProcedure(department.id)}>
              Open procedure
            </Button>
          </Box>
        </Inline>
      </Stack>
    </Box>
  );
};

// ----- On paper -----

// "On paper since 10:47 · recorded on the board for Carla Dimaano"
const onPaperLine = ({ acknowledgedBy, acknowledgedHow, acknowledgedTime }) => {
  let who = acknowledgedBy;
  if (acknowledgedHow === 'board') who = `recorded on the board for ${acknowledgedBy}`;
  if (acknowledgedHow === 'portal') who = `${acknowledgedBy}, from the portal`;
  if (acknowledgedHow === 'advance') who = `${acknowledgedBy}, in advance`;
  if (acknowledgedHow === 'agent') who = `${acknowledgedBy}, through Downtime Coach`;
  return `On paper since ${acknowledgedTime} · ${who}`;
};

const OnPaperCard = ({ department, banner, result, onOpenProcedure }) => {
  const first = department.procedures[0];
  return (
    <Box xcss={onPaperCard}>
      <Stack space="space.150">
        <Inline space="space.150" alignBlock="start">
          <InitialsTile name={department.name} style={smallInitials} color="color.text.success" size="medium" />
          <Box xcss={fillRest}>
            <Stack space="space.050">
              <Inline spread="space-between" alignBlock="center" space="space.100" shouldWrap>
                <Heading as="h4" size="xsmall">
                  {department.name}
                </Heading>
                <Lozenge appearance="success">ON PAPER</Lozenge>
              </Inline>
              <Text size="small" color="color.text.subtle">
                {onPaperLine(department)}
              </Text>
            </Stack>
          </Box>
        </Inline>
        {/* "Someone acknowledged just before you" shows here, because the card has moved to this list */}
        <AckMessage result={result} lead={banner.incidentLead} />
        <Inline spread="space-between" alignBlock="center" space="space.100" shouldWrap>
          <Text size="small" color="color.text.subtle">
            {first ? `Procedure · ${first.steps.length} ${pick(first.steps.length, 'step', 'steps')}` : 'Procedure · none found'}
          </Text>
          <Button appearance="subtle" onClick={() => onOpenProcedure(department.id)}>
            Open procedure
          </Button>
        </Inline>
      </Stack>
    </Box>
  );
};

// ----- Procedure (inside the Modal, a pop-up window) -----

const ProcedureDetails = ({ department, lead }) => (
  <Stack space="space.200">
    {department.procedures.length === 0 && <Text>{`No approved procedure found for ${department.name}.`}</Text>}
    {department.procedures.map((procedure) => (
      <Stack key={procedure.systemId} space="space.100">
        <Text weight="bold">
          {`For ${procedure.systemName} · ${procedure.version} · approved ${formatDate(procedure.approvedOn)} by ${procedure.approvedBy}`}
        </Text>
        {/* SAMPLE label first, then the step count, on one row.
            maxWidth="100%" lets the label use the full width instead of the usual 200 px. */}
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

// ----- Back-entry (task #31) -----
// After the downtime ends, coordinators and backups log how many paper forms
// have been entered back into the system. Counts only, never patient details.

const RecoveryCard = ({ task, activationId, onSaved }) => {
  // What is typed in the two boxes, starting from the counts saved so far.
  // A "ref" is remembered without redrawing the card. The boxes only start from these
  // numbers (defaultValue) and are never written back to, because writing back after
  // every key can arrive late and wipe out keys typed since.
  const counts = useRef({
    formsEntered: task.formsEntered === null ? '' : String(task.formsEntered),
    formsTotal: task.formsTotal === null ? '' : String(task.formsTotal),
  });
  const [isSaving, setIsSaving] = useState(false);
  const [error, setError] = useState(null);

  const save = async () => {
    setIsSaving(true);
    setError(null);
    try {
      // "invoke" calls logRecoveryFromPortal in src/resolvers/portal.js
      const result = await invoke('logRecoveryFromPortal', {
        activationId,
        departmentId: task.id,
        formsEntered: counts.current.formsEntered,
        formsTotal: counts.current.formsTotal,
      });
      await onSaved(); // reload, so the card shows what was saved
      if (result.error) setError(result.error);
    } catch (saveError) {
      console.error("Couldn't save the back-entry counts:", saveError);
      setError("Couldn't save. Your phone may have lost signal. Try again.");
    }
    setIsSaving(false);
  };

  return (
    <Box xcss={whiteCard}>
      <Stack space="space.150">
        <Inline spread="space-between" alignBlock="center" space="space.100" shouldWrap>
          <Heading as="h3" size="small">
            {`Back-entry for ${task.name}`}
          </Heading>
          {task.doneTime && <Lozenge appearance="success">{task.progressText}</Lozenge>}
          {!task.doneTime && task.isLate && <Lozenge appearance="removed">Late</Lozenge>}
        </Inline>
        {!task.doneTime && (
          <Stack space="space.100">
            <Text>{`${task.progressText} · due ${task.dueText}`}</Text>
            <Label labelFor={`forms-entered-${task.id}`}>Forms entered</Label>
            <Textfield
              id={`forms-entered-${task.id}`}
              type="number"
              min={0}
              defaultValue={counts.current.formsEntered}
              onChange={(event) => {
                counts.current.formsEntered = event.target.value;
              }}
            />
            <Label labelFor={`forms-total-${task.id}`}>Total forms</Label>
            <Textfield
              id={`forms-total-${task.id}`}
              type="number"
              min={0}
              defaultValue={counts.current.formsTotal}
              onChange={(event) => {
                counts.current.formsTotal = event.target.value;
              }}
            />
            {error && <ErrorMessage>{error}</ErrorMessage>}
            {/* While saving it shows a spinner and can't be pressed again */}
            <LoadingButton appearance="primary" shouldFitContainer isLoading={isSaving} onClick={save}>
              Save
            </LoadingButton>
          </Stack>
        )}
      </Stack>
    </Box>
  );
};

// ----- The banner -----

const App = () => {
  const [banner, setBanner] = useState(null); // the last data that loaded, or null
  const [ack, setAck] = useState(null); // the last Acknowledge press and its result
  const [openProcedureId, setOpenProcedureId] = useState(null); // department whose procedure is open, or null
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

  // During recovery only coordinators and backups see anything: their own back-entry cards
  if (banner.activation.status === 'recovering') {
    if (banner.recoveryTasks.length === 0) return null;
    return (
      <Stack alignInline="center">
        <Box xcss={contentStyle}>
          <Stack space="space.200">
            {banner.recoveryTasks.map((task) => (
              <RecoveryCard key={task.id} task={task} activationId={banner.activation.id} onSaved={load} />
            ))}
          </Stack>
        </Box>
      </Stack>
    );
  }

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
  const needsYou = sortedDepartments.filter((department) => department.status !== 'acknowledged');
  const onPaper = sortedDepartments.filter((department) => department.status === 'acknowledged');
  // The procedure pop-up follows the latest data, and closes if its department is no longer listed
  const openDepartment = myDepartments.find((department) => department.id === openProcedureId);
  const resultFor = (department) => (ack?.departmentId === department.id ? ack : null);

  return (
    <Stack alignInline="center">
      <Box xcss={contentStyle}>
        <Stack space="space.300">
          <HeaderCard activation={activation} subtitle={subtitle} lead={banner.incidentLead} />
          {myDepartments.length === 0 && <WhatThisMeans banner={banner} />}
          {myDepartments.length > 0 && <StatusTiles myDepartments={myDepartments} />}

          {needsYou.length > 0 && (
            <Stack space="space.150">
              <SectionHeading title="Needs you now" count={needsYou.length} badgeAppearance="important" />
              {/* Two cards per row; "stretch" makes the two the same height */}
              {inPairs(needsYou).map((pair) => (
                <Inline key={pair[0].id} space="space.200" alignBlock="stretch" shouldWrap>
                  {pair.map((department) => (
                    <FeaturedCard
                      key={department.id}
                      department={department}
                      banner={banner}
                      result={resultFor(department)}
                      onAcknowledge={acknowledge}
                      onOpenProcedure={setOpenProcedureId}
                    />
                  ))}
                </Inline>
              ))}
            </Stack>
          )}

          {onPaper.length > 0 && (
            <Stack space="space.150">
              <SectionHeading title="On paper" count={onPaper.length} badgeAppearance="success" />
              {inPairs(onPaper).map((pair) => (
                <Inline key={pair[0].id} space="space.200" alignBlock="stretch" shouldWrap>
                  {pair.map((department) => (
                    <OnPaperCard
                      key={department.id}
                      department={department}
                      banner={banner}
                      result={resultFor(department)}
                      onOpenProcedure={setOpenProcedureId}
                    />
                  ))}
                </Inline>
              ))}
              <Box xcss={blueBox}>
                <Text color="color.text.accent.blue.bolder">
                  {`Keep using paper until Fallback says ${activation.systemNames} ${pick(activation.systemCount, 'is', 'are')} back.`}
                </Text>
              </Box>
            </Stack>
          )}
        </Stack>
      </Box>

      <ModalTransition>
        {openDepartment && (
          <Modal onClose={() => setOpenProcedureId(null)}>
            <ModalHeader>
              <ModalTitle>{`${openDepartment.name}: your paper procedure`}</ModalTitle>
            </ModalHeader>
            <ModalBody>
              <ProcedureDetails department={openDepartment} lead={banner.incidentLead} />
            </ModalBody>
            <ModalFooter>
              <Button onClick={() => setOpenProcedureId(null)}>Close</Button>
              {/* Closes the pop-up first, so the spinner or any message shows on the card behind it */}
              {openDepartment.status !== 'acknowledged' && (
                <Button
                  appearance="primary"
                  onClick={() => {
                    setOpenProcedureId(null);
                    acknowledge(openDepartment.id);
                  }}
                >
                  {`Acknowledge for ${openDepartment.name}`}
                </Button>
              )}
            </ModalFooter>
          </Modal>
        )}
      </ModalTransition>
    </Stack>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
