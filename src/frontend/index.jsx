// Command board (task #27): the Jira global page.
// Shows every department in the active downtime or drill and refreshes every 30 seconds.
// With nothing active, it can also show the planned board of a scheduled downtime (task #30).
// The data comes from getCommandBoard in src/resolvers/index.js.

import React, { useCallback, useEffect, useRef, useState } from 'react';
import ForgeReconciler, {
  Badge,
  Box,
  Button,
  DatePicker,
  DynamicTable,
  ErrorMessage,
  Heading,
  HelperMessage,
  Inline,
  Label,
  List,
  ListItem,
  LoadingButton,
  Lozenge,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  RequiredAsterisk,
  SectionMessage,
  Select,
  Spinner,
  Stack,
  Text,
  Textfield,
  TimePicker,
  User,
  xcss,
} from '@forge/react';
import { invoke, router } from '@forge/bridge';

// ----- Styles -----
// xcss describes how a Box looks. Colours and spacing are Atlassian tokens (named design values).
// "width: 0" with flexGrow and minWidth shares a row out evenly, and anything that can't
// fit its minimum width wraps onto the next line. That is how the page stacks on a phone.

// Less padding on a phone (below 480 px), so the cards get more room
const pageStyle = xcss({
  backgroundColor: 'elevation.surface.sunken',
  padding: 'space.150',
  '@media (min-width: 30rem)': { padding: 'space.300' },
});
const contentStyle = xcss({ width: '100%', maxWidth: '1280px' });
const whiteCard = xcss({
  backgroundColor: 'elevation.surface',
  padding: 'space.200',
  borderRadius: 'radius.xlarge', // about 12 px
});

// DRILL and LIVE badges in the header
const stateBadgeBase = { paddingInline: 'space.100', paddingBlock: 'space.025', borderRadius: 'radius.small' };
const drillBadge = xcss({ ...stateBadgeBase, backgroundColor: 'color.background.discovery.bold' });
const liveBadge = xcss({ ...stateBadgeBase, backgroundColor: 'color.background.neutral.bold' });

// Navy banner and its number tiles.
// Below 480 px (a phone) the banner and tiles have less padding and no minimum widths, so nothing
// sticks out of the banner. The "@media (min-width: 30rem)" parts apply from 480 px up, like the portal.
const bannerStyle = xcss({
  backgroundColor: 'color.background.brand.boldest',
  padding: 'space.200',
  borderRadius: 'radius.xlarge', // about 12 px
  '@media (min-width: 30rem)': { padding: 'space.300' },
});
const tileSize = {
  flexGrow: 1,
  width: '0', // with flexGrow, the two tiles of a pair share its row evenly
  minWidth: '0',
  padding: 'space.100',
  borderRadius: 'radius.xlarge',
  '@media (min-width: 30rem)': { minWidth: '120px', padding: 'space.200' }, // 4 in a row on a computer
};
// Two tiles side by side. Both pairs fit in one row on a computer (4 tiles);
// on a narrow screen each pair gets its own row (2 + 2, never 3 + 1). On a phone each pair takes the full width.
const tilePair = xcss({
  flexGrow: 1,
  width: '100%',
  '@media (min-width: 30rem)': { width: '0', minWidth: '252px' }, // two 120 px tiles plus the space between
});
const overdueTile = xcss({ ...tileSize, backgroundColor: 'elevation.surface' });
const blueTile = xcss({ ...tileSize, backgroundColor: 'color.background.brand.bold.hovered' });
const segmentSize = { flexGrow: 1, width: '0', height: '6px', borderRadius: 'radius.full' };
const filledSegment = xcss({ ...segmentSize, backgroundColor: 'elevation.surface' });
const emptySegment = xcss({ ...segmentSize, backgroundColor: 'color.background.accent.blue.subtle' });

// "Upcoming planned downtime" card: one light-blue box per downtime, with a PLANNED badge
// and one segment per department (filled once it has acknowledged in advance)
// Less padding on a phone (narrower than 480 px), so "Cancel downtime" fits, like the portal's tiles
const upcomingBox = xcss({
  backgroundColor: 'color.background.accent.blue.subtlest',
  padding: 'space.100',
  borderRadius: 'radius.xlarge',
  '@media (min-width: 30rem)': { padding: 'space.200' },
});
const plannedBadge = xcss({ ...stateBadgeBase, backgroundColor: 'color.background.accent.teal.bolder' });
const advanceSegment = xcss({ ...segmentSize, backgroundColor: 'color.background.brand.bold' });
const notYetSegment = xcss({ ...segmentSize, backgroundColor: 'color.background.accent.blue.subtler' });

// Schedule form: the date and the time share a row, on a phone too
const halfRow = xcss({ flexGrow: 1, width: '0' });

// Start drill footer: takes the full width, so the reason sits on the left and the buttons on the right
const footerRow = xcss({ width: '100%' });

// Status lanes and department cards.
// On a phone (below 480 px) lanes, columns and cards take the full width with no minimum width,
// so none is wider than the page. From 480 px up they share rows as before.
const laneBase = {
  flexGrow: 1,
  width: '100%',
  backgroundColor: 'color.background.accent.blue.subtlest',
  padding: 'space.200',
  borderRadius: 'radius.xlarge',
  '@media (min-width: 30rem)': { width: '0', minWidth: '260px' },
};
const laneStyle = xcss(laneBase);
// A lane twice as wide as the others, with its cards side by side where they fit (planned board)
const wideLaneStyle = xcss({ ...laneBase, flexGrow: 2 });
const laneCardColumn = xcss({
  flexGrow: 1,
  width: '100%',
  '@media (min-width: 30rem)': { width: '0', minWidth: '240px' },
});
const departmentCardBase = {
  backgroundColor: 'elevation.surface',
  padding: 'space.200',
  borderRadius: 'radius.xlarge',
  borderStyle: 'solid',
  borderWidth: 'border.width.selected',
};
// Every card has an outline the same colour as the card, so selecting one doesn't make it jump
const departmentCard = xcss({ ...departmentCardBase, borderColor: 'color.border.inverse' });
const selectedDepartmentCard = xcss({ ...departmentCardBase, borderColor: 'color.border.brand' });
// Small "Backup asked" / "No backup" pills next to the coordinator
const pillBase = { paddingInline: 'space.100', paddingBlock: 'space.025', borderRadius: 'radius.full' };
const backupAskedPill = xcss({ ...pillBase, backgroundColor: 'color.background.accent.blue.subtlest' });
const noBackupPill = xcss({ ...pillBase, backgroundColor: 'color.background.neutral' });

// The two big cards: selected department (about two thirds) and activity log
const bigCardBase = { width: '0', backgroundColor: 'elevation.surface', borderRadius: 'radius.xlarge' };
// On a phone (below 480 px) the selected department takes the full width, so it's never wider than the page
const selectedCardStyle = xcss({
  ...bigCardBase,
  flexGrow: 2,
  width: '100%',
  '@media (min-width: 30rem)': { width: '0', minWidth: '300px' },
});
const logCardStyle = xcss({
  ...bigCardBase,
  flexGrow: 1,
  width: '100%',
  padding: 'space.200',
  '@media (min-width: 30rem)': { width: '0', minWidth: '260px', padding: 'space.300' },
});
const titleStrip = xcss({
  backgroundColor: 'color.background.brand.boldest',
  padding: 'space.200',
  borderTopLeftRadius: 'radius.xlarge',
  borderTopRightRadius: 'radius.xlarge',
  '@media (min-width: 30rem)': { padding: 'space.300' },
});
const selectedBody = xcss({ padding: 'space.200', '@media (min-width: 30rem)': { padding: 'space.300' } });
// Contacts and procedures inside the selected department: side by side from 480 px, stacked on a phone
const contactColumn = xcss({
  flexGrow: 1,
  width: '100%',
  '@media (min-width: 30rem)': { width: '0', minWidth: '180px' },
});
const procedureColumn = xcss({
  flexGrow: 2,
  width: '100%',
  '@media (min-width: 30rem)': { width: '0', minWidth: '240px' },
});
const contactTile = xcss({
  backgroundColor: 'color.background.accent.blue.subtlest',
  padding: 'space.150',
  borderRadius: 'radius.xlarge',
});

// Activity log: the pale blue line that joins the dots. Each row draws its own pieces of it.
const lineColor = 'color.background.accent.blue.subtler';
const lineAboveDot = xcss({ width: '2px', height: '4px', backgroundColor: lineColor });
const spaceAboveDot = xcss({ width: '2px', height: '4px' }); // top row: nothing above it
const lineBelowDot = xcss({ width: '2px', flexGrow: 1, backgroundColor: lineColor }); // stretches to the row's bottom
const dotSize = { width: '10px', height: '10px', borderRadius: 'radius.full' };
const dot = xcss({ ...dotSize, backgroundColor: 'color.background.brand.bold' });
const overdueDot = xcss({ ...dotSize, backgroundColor: 'color.background.danger.bold' });
// The space under each row's text also keeps the line going down to the next dot
const rowText = xcss({ flexGrow: 1, paddingBlockEnd: 'space.200' });

// ----- Small pieces -----

// "1 minute" or "10 minutes"
const countText = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "2026-09-15" becomes "15 Sep 2026". Anything else is shown as it was saved.
const formatDate = (isoDate) => {
  const [year, month, day] = String(isoDate).split('-');
  const monthName = MONTHS[Number(month) - 1];
  return monthName && day ? `${Number(day)} ${monthName} ${year}` : isoDate;
};

const firstName = (person) => person.name.split(' ')[0];

// "46 min", or "3 h 46 min" from 60 minutes on
const formatMinutes = (minutes) =>
  minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${minutes % 60} min` : ''}`;

const MINUTES_PER_DAY = 24 * 60;

// "12 min", "3 h 46 min", or from one day on "7 days 4 h" (the minutes are left out)
const formatStartsIn = (minutes) => {
  if (minutes < MINUTES_PER_DAY) return formatMinutes(minutes);
  const hours = Math.floor((minutes % MINUTES_PER_DAY) / 60);
  return `${countText(Math.floor(minutes / MINUTES_PER_DAY), 'day')}${hours ? ` ${hours} h` : ''}`;
};

// "2 h", "45 min", or "1 day 2 h 30 min"
const formatDuration = (minutes) => {
  if (minutes < MINUTES_PER_DAY) return formatMinutes(minutes);
  const rest = minutes % MINUTES_PER_DAY;
  return `${countText(Math.floor(minutes / MINUTES_PER_DAY), 'day')}${rest ? ` ${formatMinutes(rest)}` : ''}`;
};

// Shows a department's status. Acknowledged ones show acknowledgedLabel instead, in green:
// the time, "In advance", or on the planned board the date.
// overdueText says how late, e.g. "3 min late" (Lozenge shows it in capitals).
const StatusLozenge = ({ department, overdueText }) => {
  if (department.status === 'acknowledged') {
    return <Lozenge appearance="success">{department.acknowledgedLabel}</Lozenge>;
  }
  if (department.status === 'overdue') return <Lozenge appearance="removed">{overdueText}</Lozenge>;
  return <Lozenge>Waiting</Lozenge>;
};

// Sunken page background, with the content at most 1280 px wide and centred
const Page = ({ children }) => (
  <Box xcss={pageStyle}>
    <Stack alignInline="center">
      <Box xcss={contentStyle}>
        <Stack space="space.300">{children}</Stack>
      </Box>
    </Stack>
  </Box>
);

// ----- Header -----

const StateBadge = ({ isDrill }) => (
  <Box xcss={isDrill ? drillBadge : liveBadge}>
    <Text size="small" weight="bold" color="color.text.inverse">
      {isDrill ? 'DRILL' : 'LIVE'}
    </Text>
  </Box>
);

// Teal PLANNED badge, on the planned board and the Upcoming card
const PlannedBadge = () => (
  <Box xcss={plannedBadge}>
    <Text size="small" weight="bold" color="color.text.inverse">
      PLANNED
    </Text>
  </Box>
);

// isPlanned: the planned board is showing, with its own buttons instead of Schedule and Start drill
const Header = ({
  activation,
  isAdmin,
  anythingRunning,
  onSchedule,
  isPlanned,
  onBack,
  onCancelPlan,
  onStartDrill,
  onEndDrill,
}) => (
  <Inline spread="space-between" alignBlock="center" space="space.150" shouldWrap>
    <Inline space="space.150" alignBlock="center">
      <Heading as="h1">Command board</Heading>
      {activation && <StateBadge isDrill={activation.type === 'drill'} />}
      {isPlanned && <PlannedBadge />}
    </Inline>
    <Inline space="space.100" alignBlock="start" shouldWrap>
      {isPlanned && (
        <Button appearance="subtle" onClick={onBack}>
          Back to command board
        </Button>
      )}
      {isPlanned && isAdmin && <Button onClick={onCancelPlan}>Cancel this downtime</Button>}
      {/* Schedule downtime also shows during recovery, which can last a day */}
      {(!activation || activation.status === 'recovering') && !isPlanned && isAdmin && (
        <Button onClick={onSchedule}>Schedule downtime</Button>
      )}
      {!activation && !isPlanned && isAdmin && (
        <Stack space="space.050">
          <Button appearance="primary" isDisabled={anythingRunning} onClick={onStartDrill}>
            Start drill
          </Button>
          {anythingRunning && (
            <Text size="small" color="color.text.subtle">
              One downtime at a time. Finish the current one first.
            </Text>
          )}
        </Stack>
      )}
      {activation?.type === 'drill' && activation.status === 'active' && isAdmin && (
        <Button onClick={onEndDrill}>End drill</Button>
      )}
      {activation?.incidentKey && (
        <Button onClick={() => router.navigate(`/browse/${activation.incidentKey}`)}>
          {`Open incident ${activation.incidentKey}`}
        </Button>
      )}
    </Inline>
  </Inline>
);

// ----- Banner -----

// Navy banner: a title, a line under it, and four tiles in two pairs
const BannerFrame = ({ title, subtitle, tiles }) => (
  <Box xcss={bannerStyle}>
    <Stack space="space.200">
      <Stack space="space.050">
        <Heading as="h2" size="medium" color="color.text.inverse">
          {title}
        </Heading>
        <Text color="color.text.inverse">{subtitle}</Text>
      </Stack>
      {/* "stretch" makes the tiles the same height */}
      <Inline space="space.150" alignBlock="stretch" shouldWrap>
        <Box xcss={tilePair}>
          <Inline space="space.150" alignBlock="stretch">
            {tiles[0]}
            {tiles[1]}
          </Inline>
        </Box>
        <Box xcss={tilePair}>
          <Inline space="space.150" alignBlock="stretch">
            {tiles[2]}
            {tiles[3]}
          </Inline>
        </Box>
      </Inline>
    </Stack>
  </Box>
);

// The white tile: a coloured label, a number, and an optional line under it in the same colour
const WhiteTile = ({ label, color, count, detail }) => (
  <Box xcss={overdueTile}>
    <Stack space="space.050">
      <Text size="small" weight="bold" color={color}>
        {label}
      </Text>
      {/* The only number in Heading's largest size, so it stands out most */}
      <Heading as="span" size="xxlarge">
        {String(count)}
      </Heading>
      {detail && (
        <Text size="small" color={color}>
          {detail}
        </Text>
      )}
    </Stack>
  </Box>
);

// A blue tile: a label, a value, and anything under it (a line of text or segments)
const BlueTile = ({ label, value, space = 'space.050', children }) => (
  <Box xcss={blueTile}>
    <Stack space={space}>
      <Text size="small" weight="bold" color="color.text.inverse">
        {label}
      </Text>
      <Heading as="span" size="large" color="color.text.inverse">
        {value}
      </Heading>
      {children}
    </Stack>
  </Box>
);

const TileNote = ({ children }) => (
  <Text size="small" color="color.text.inverse">
    {children}
  </Text>
);

// One segment per department; the first "filled" ones are filled in
const Segments = ({ total, filled }) => (
  <Inline space="space.050">
    {Array.from({ length: total }, (_, index) => (
      <Box key={index} xcss={index < filled ? filledSegment : emptySegment} />
    ))}
  </Inline>
);

const Banner = ({ board, active, overdue, waiting, acknowledged }) => {
  const { type, incidentKey, name, startedTime } = board.activation;
  const deadlineText = `deadline ${countText(board.deadlineMinutes, 'minute')}`;
  let subtitle = `Started ${startedTime} · ${deadlineText}`;
  if (type === 'drill') subtitle = `Drill started ${startedTime} · ${deadlineText}`;
  else if (incidentKey) subtitle = `Incident ${incidentKey} · started ${startedTime} · ${deadlineText}`;
  else if (type === 'planned') subtitle = `${name} · started ${startedTime} · ${deadlineText}`;

  return (
    <BannerFrame
      title={`${board.activation.systemNames} down`}
      subtitle={subtitle}
      tiles={[
        <WhiteTile
          key="overdue"
          label="Overdue"
          color="color.text.danger"
          count={overdue.length}
          detail={overdue.length > 0 && overdue.map((department) => department.name).join(', ')}
        />,
        <BlueTile key="acknowledged" label="Acknowledged" value={`${acknowledged.length} of ${active.length}`} space="space.100">
          <Segments total={active.length} filled={acknowledged.length} />
        </BlueTile>,
        <BlueTile key="waiting" label="Waiting" value={String(waiting.length)}>
          {waiting.length === 0 && <TileNote>Nobody still waiting</TileNote>}
        </BlueTile>,
        <BlueTile key="since" label="Since start" value={formatMinutes(board.minutesSinceStart)}>
          <TileNote>{`${board.deadlinePassed ? 'Deadline passed at' : 'Deadline at'} ${board.deadlineTime}`}</TileNote>
        </BlueTile>,
      ]}
    />
  );
};

// The planned board's banner (task #30). Nothing is overdue before it starts, so the white tile is blue text.
const PlannedBanner = ({ plan, waiting, acknowledged }) => {
  const total = waiting.length + acknowledged.length;
  const when = `${plan.whenText} (${plan.timeZone})`;
  return (
    <BannerFrame
      title={plan.name}
      // A typed name may not say which systems, so they are added
      subtitle={plan.systemNames ? `${plan.systemNames} · ${when}` : when}
      tiles={[
        <WhiteTile
          key="waiting"
          label="Not acknowledged yet"
          color="color.text.accent.blue.bolder"
          count={waiting.length}
          detail={
            waiting.length > 0 ? waiting.map((department) => department.name).join(', ') : 'Everyone has acknowledged'
          }
        />,
        <BlueTile key="advance" label="Acknowledged in advance" value={`${acknowledged.length} of ${total}`} space="space.100">
          <Segments total={total} filled={acknowledged.length} />
        </BlueTile>,
        // Past the start time, but the 5-minute check hasn't started it yet
        <BlueTile
          key="starts"
          label="Starts in"
          value={plan.minutesUntilStart > 0 ? formatStartsIn(plan.minutesUntilStart) : 'Any minute'}
        >
          <TileNote>{`Starts by itself at ${plan.startTime}`}</TileNote>
        </BlueTile>,
        <BlueTile key="duration" label="Duration" value={formatDuration(plan.durationMinutes)}>
          <TileNote>{`Recovery starts at ${plan.recoveryTime}`}</TileNote>
        </BlueTile>,
      ]}
    />
  );
};

// ----- Status lanes and department cards -----

// ----- Acknowledge results -----
// "ack" remembers the last Acknowledge press: { departmentId, from ('card' or 'strip'), state, text }.
// state is 'saving', 'failed' (couldn't save), 'refused' (not allowed) or 'beaten' (someone was first).

const isSavingFor = (ack, departmentId) => ack?.state === 'saving' && ack.departmentId === departmentId;

// The result to show for this department in this place, if any
const resultFor = (ack, departmentId, from) =>
  ack && ack.state !== 'saving' && ack.departmentId === departmentId && ack.from === from ? ack : null;

const AckMessage = ({ result }) => (
  <SectionMessage appearance={result.state === 'beaten' ? 'information' : 'error'}>
    <Text>{result.text}</Text>
  </SectionMessage>
);

// Cards aren't clickable: only their buttons do something
const DepartmentCard = ({ department, minutesLate, isSelected, onView, ack, onAcknowledge }) => {
  const { coordinator } = department;
  const result = resultFor(ack, department.id, 'card');
  return (
    <Box xcss={isSelected ? selectedDepartmentCard : departmentCard}>
      <Stack space="space.100">
        {/* On a narrow screen the status label wraps under the name instead of being cut off */}
        <Inline spread="space-between" alignBlock="center" space="space.100" rowSpace="space.050" shouldWrap>
          <Text weight="bold">{department.name}</Text>
          <StatusLozenge department={department} overdueText={`${formatMinutes(minutesLate)} late`} />
        </Inline>
        {result && <AckMessage result={result} />}
        {department.status === 'acknowledged' ? (
          // "span" avoids the extra space Jira puts above a second paragraph
          <Text as="span" size="small" color="color.text.subtle">
            {department.acknowledgedNote}
          </Text>
        ) : (
          <Stack space="space.100">
            <Inline space="space.100" alignBlock="center" shouldWrap>
              <Text size="small">
                {`${coordinator.name}${coordinator.extension ? ` · ext. ${coordinator.extension}` : ''}`}
              </Text>
              {department.status === 'overdue' && department.backup && (
                <Box xcss={backupAskedPill}>
                  <Text size="small" color="color.text.accent.blue.bolder">
                    Backup asked
                  </Text>
                </Box>
              )}
              {department.status === 'overdue' && !department.backup && (
                <Box xcss={noBackupPill}>
                  <Text size="small">No backup</Text>
                </Box>
              )}
            </Inline>
            <Inline space="space.100" shouldWrap>
              {/* While saving it shows a spinner and can't be pressed again */}
              <LoadingButton
                isLoading={isSavingFor(ack, department.id)}
                onClick={() => onAcknowledge(department.id, 'card')}
              >
                {result?.state === 'failed' ? 'Try again' : 'Acknowledge'}
              </LoadingButton>
              <Button appearance="subtle" onClick={onView}>
                View procedure
              </Button>
            </Inline>
          </Stack>
        )}
      </Stack>
    </Box>
  );
};

// badgeAppearance gives each lane its colour (red, blue or green) on the count badge.
// emptyDetail (optional) adds a small line under a bold emptyText.
// isWide (optional) makes the lane twice as wide, with its cards side by side where they fit.
const Lane = ({
  title,
  badgeAppearance,
  departments,
  emptyText,
  emptyDetail,
  minutesLate,
  selectedId,
  onView,
  ack,
  onAcknowledge,
  isWide,
}) => {
  const cards = departments.map((department) => (
    <DepartmentCard
      key={department.id}
      department={department}
      minutesLate={minutesLate}
      isSelected={department.id === selectedId}
      onView={() => onView(department.id)}
      ack={ack}
      onAcknowledge={onAcknowledge}
    />
  ));

  return (
    <Box xcss={isWide ? wideLaneStyle : laneStyle}>
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center">
          <Heading as="h2" size="small">
            {title}
          </Heading>
          <Badge appearance={badgeAppearance}>{departments.length}</Badge>
        </Inline>
        {departments.length === 0 && (
          <Box xcss={whiteCard}>
            {emptyDetail ? (
              <Stack space="space.050">
                <Text as="span" align="center" weight="bold">
                  {emptyText}
                </Text>
                <Text as="span" align="center" size="small" color="color.text.subtle">
                  {emptyDetail}
                </Text>
              </Stack>
            ) : (
              <Text align="center" color="color.text.subtle">
                {emptyText}
              </Text>
            )}
          </Box>
        )}
        {isWide ? (
          <Inline space="space.150" shouldWrap>
            {cards.map((card) => (
              <Box key={card.key} xcss={laneCardColumn}>
                {card}
              </Box>
            ))}
          </Inline>
        ) : (
          cards
        )}
      </Stack>
    </Box>
  );
};

// ----- Selected department -----

const ContactTile = ({ label, person }) => (
  <Box xcss={contactTile}>
    {/* "span" avoids the extra space Jira puts above a second paragraph */}
    <Stack space="space.050">
      <Text as="span" size="small" color="color.text.subtle">
        {label}
      </Text>
      <Text as="span">{person.name}</Text>
      {person.extension && (
        <Text as="span" size="large" weight="bold">
          {`ext. ${person.extension}`}
        </Text>
      )}
    </Stack>
  </Box>
);

const Procedure = ({ procedure }) => (
  <Stack space="space.100">
    <Heading as="h3" size="small">
      {procedure.title}
    </Heading>
    {procedure.label && <Text weight="bold">{procedure.label}</Text>}
    <Text size="small" color="color.text.subtle">
      {`${procedure.version} · approved ${formatDate(procedure.approvedOn)} by ${procedure.approvedBy}`}
    </Text>
    <List type="ordered">
      {procedure.steps.map((step, index) => (
        <ListItem key={index}>{step}</ListItem>
      ))}
    </List>
  </Stack>
);

const SelectedDepartment = ({ department, minutesLate, ack, onAcknowledge }) => {
  const { name, coordinator, backup, escalatedTime, procedures } = department;
  const helper = `${firstName(coordinator)}${backup ? ` or ${firstName(backup)}` : ''} phoned in? Record it for them.`;
  const result = resultFor(ack, department.id, 'strip');

  return (
    <Box xcss={selectedCardStyle}>
      <Box xcss={titleStrip}>
        {/* Name on the left, button on the right. On a narrow screen the button wraps under the name. */}
        <Inline spread="space-between" alignBlock="start" space="space.200" rowSpace="space.150" shouldWrap>
          <Inline space="space.100" alignBlock="center" shouldWrap>
            <Heading as="h2" size="medium" color="color.text.inverse">
              {name}
            </Heading>
            <StatusLozenge department={department} overdueText={`Overdue ${formatMinutes(minutesLate)}`} />
          </Inline>
          {department.status !== 'acknowledged' && (
            <Stack space="space.050" alignInline="start">
              {/* While saving it shows a spinner and can't be pressed again */}
              <LoadingButton
                appearance="primary"
                isLoading={isSavingFor(ack, department.id)}
                onClick={() => onAcknowledge(department.id, 'strip')}
              >
                {result?.state === 'failed' ? 'Try again' : `Acknowledge for ${name}`}
              </LoadingButton>
              <Text size="small" color="color.text.inverse">
                {helper}
              </Text>
            </Stack>
          )}
        </Inline>
      </Box>
      <Box xcss={selectedBody}>
        <Stack space="space.300">
          {result && <AckMessage result={result} />}
          <Inline space="space.300" shouldWrap>
            <Box xcss={contactColumn}>
              <Stack space="space.150">
                <ContactTile label="Coordinator" person={coordinator} />
                {backup ? (
                  <ContactTile label={escalatedTime ? `Backup · asked ${escalatedTime}` : 'Backup'} person={backup} />
                ) : (
                  <Box xcss={contactTile}>
                    <Text>No backup</Text>
                  </Box>
                )}
              </Stack>
            </Box>
            <Box xcss={procedureColumn}>
              <Stack space="space.300">
                {procedures.length === 0 && <Text>No approved procedure found for this department.</Text>}
                {procedures.map((procedure) => (
                  <Procedure key={procedure.systemId} procedure={procedure} />
                ))}
              </Stack>
            </Box>
          </Inline>
        </Stack>
      </Box>
    </Box>
  );
};

// ----- Activity log -----

const ActivityLog = ({ events }) => (
  <Stack space="space.200">
    <Inline space="space.100" alignBlock="center">
      <Heading as="h2" size="small">
        Activity log
      </Heading>
      <Badge>{`${events.length} ${events.length === 1 ? 'event' : 'events'}`}</Badge>
    </Inline>
    <Stack>
      {events.map((event, index) => (
        // "stretch" makes the dot column as tall as the row, so the line below the dot can fill it
        <Inline key={`${event.at}-${index}`} space="space.150" alignBlock="stretch">
          <Stack alignInline="center">
            <Box xcss={index === 0 ? spaceAboveDot : lineAboveDot} />
            <Box xcss={event.overdue ? overdueDot : dot} />
            {index < events.length - 1 && <Box xcss={lineBelowDot} />}
          </Stack>
          <Box xcss={rowText}>
            {/* "span" avoids the extra space Jira puts above a second paragraph */}
            <Stack space="space.050">
              <Text as="span" weight="bold">
                {event.time}
              </Text>
              <Text as="span">{event.text}</Text>
              {/* A planned downtime's "Scheduled" event names the admin. User shows their Jira name and picture. */}
              {event.scheduledByAccountId && (
                <Inline space="space.050" alignBlock="center">
                  <Text as="span">by</Text>
                  <User accountId={event.scheduledByAccountId} />
                </Inline>
              )}
            </Stack>
          </Box>
        </Inline>
      ))}
    </Stack>
  </Stack>
);

// ----- Stood down group -----

const StoodDownGroup = ({ departments }) => {
  const [isOpen, setIsOpen] = useState(false); // starts collapsed

  return (
    <Box xcss={whiteCard}>
      <Stack space="space.100" alignInline="start">
        <Button appearance="subtle" onClick={() => setIsOpen(!isOpen)}>
          {`Stood down (${departments.length})`}
        </Button>
        {isOpen && departments.length === 0 && (
          <Text color="color.text.subtle">No departments have been stood down.</Text>
        )}
        {isOpen && departments.map((department) => <Text key={department.id}>{department.name}</Text>)}
      </Stack>
    </Box>
  );
};

// ----- Back-entry (task #31) -----
// Shown instead of the lanes once the downtime has ended, until every department is done.

const RECOVERY_HEAD = {
  cells: [
    { key: 'department', content: 'Department' },
    { key: 'progress', content: 'Back-entry' },
    { key: 'due', content: 'Due' },
    { key: 'actions', content: '' },
  ],
};

// "Due 14:00 tomorrow", or a red "Late" once the deadline has passed. Done tasks show a dash.
const DueCell = ({ task }) => {
  if (task.doneTime) return <Text color="color.text.subtle">—</Text>;
  if (task.isLate) return <Lozenge appearance="removed">Late</Lozenge>;
  return <Text>{`Due ${task.dueText}`}</Text>;
};

const Recovery = ({ board, onUpdate }) => {
  const tasks = board.recoveryTasks;
  const doneCount = tasks.filter((task) => task.doneTime).length;
  const { activation } = board;
  let ended = `${activation.systemNames} downtime ended ${activation.endedTime}`;
  if (activation.type === 'drill') ended = `Drill ended ${activation.endedTime}`;
  else if (activation.incidentKey) ended = `Incident ${activation.incidentKey} resolved ${activation.endedTime}`;

  const rows = tasks.map((task) => ({
    key: task.id,
    cells: [
      { key: 'department', content: task.name },
      {
        key: 'progress',
        content: task.doneTime ? (
          <Lozenge appearance="success">{task.progressText}</Lozenge>
        ) : (
          <Text>{task.progressText}</Text>
        ),
      },
      { key: 'due', content: <DueCell task={task} /> },
      {
        key: 'actions',
        content: task.doneTime ? null : <Button onClick={() => onUpdate(task)}>Update</Button>,
      },
    ],
  }));

  return (
    <Box xcss={whiteCard}>
      <Stack space="space.200">
        <Stack space="space.050">
          <Heading as="h2" size="medium">
            Back-entry
          </Heading>
          <Text color="color.text.subtle">{`${ended} · ${doneCount} of ${tasks.length} departments done`}</Text>
        </Stack>
        <DynamicTable head={RECOVERY_HEAD} rows={rows} emptyView={<Text>No back-entry tasks.</Text>} />
      </Stack>
    </Box>
  );
};

// The Update pop-up. editing: { task, isSaving, error }
// counts.current holds what is typed: { formsEntered, formsTotal }.
// The boxes only start from the saved counts (defaultValue) and are never written back to,
// because writing back after every key can arrive late and wipe out keys typed since.
const RecoveryModal = ({ editing, setEditing, counts, onSave }) => (
  <Modal onClose={() => setEditing(null)}>
    <ModalHeader>
      <ModalTitle>{`Back-entry for ${editing.task.name}`}</ModalTitle>
    </ModalHeader>
    <ModalBody>
      <Stack space="space.100">
        <Label labelFor="recovery-forms-entered">Forms entered</Label>
        <Textfield
          id="recovery-forms-entered"
          type="number"
          min={0}
          defaultValue={counts.current.formsEntered}
          onChange={(event) => {
            counts.current.formsEntered = event.target.value;
          }}
        />
        <Label labelFor="recovery-forms-total">Total forms</Label>
        <Textfield
          id="recovery-forms-total"
          type="number"
          min={0}
          defaultValue={counts.current.formsTotal}
          onChange={(event) => {
            counts.current.formsTotal = event.target.value;
          }}
        />
        {editing.error && <ErrorMessage>{editing.error}</ErrorMessage>}
      </Stack>
    </ModalBody>
    <ModalFooter>
      <Button onClick={() => setEditing(null)}>Cancel</Button>
      {/* While saving it shows a spinner and can't be pressed again */}
      <LoadingButton appearance="primary" isLoading={editing.isSaving} onClick={onSave}>
        Save
      </LoadingButton>
    </ModalFooter>
  </Modal>
);

// ----- Schedule downtime form (task #30) -----

// "Lab orders", "Lab orders and Pharmacy", or "Lab orders, Pharmacy and Radiology", like the backend
const joinNames = (names) =>
  names.length <= 1 ? names.join('') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

const emptyForm = { name: '', systems: [], startDate: '', startTime: '', endDate: '', endTime: '' };

// A date and a time side by side, also on a phone. Both are marked invalid when the error is about this row.
// The date shows as "20 Dec 2026", but the pickers still give back "2026-12-20" and "14:07".
// The time uses a 24-hour clock and can be typed, like 14:07.
const DateAndTime = ({ id, timeLabel, date, time, isInvalid, onDateChange, onTimeChange }) => (
  <Inline space="space.100">
    <Box xcss={halfRow}>
      <DatePicker
        id={`${id}-date`}
        value={date}
        isInvalid={isInvalid}
        dateFormat="D MMM YYYY"
        onChange={onDateChange}
      />
    </Box>
    <Box xcss={halfRow}>
      <TimePicker
        label={timeLabel}
        value={time}
        isInvalid={isInvalid}
        timeIsEditable
        timeFormat="HH:mm"
        placeholder="14:00"
        onChange={onTimeChange}
      />
    </Box>
  </Inline>
);

// The pop-up form behind "Schedule downtime". It loads the systems and their departments when it opens.
// onSaved runs after a successful save; it closes the form and reloads the board.
const ScheduleForm = ({ onClose, onSaved }) => {
  const [options, setOptions] = useState(null); // { timeZone, systems } once loaded
  const [loadError, setLoadError] = useState(null);
  const [form, setForm] = useState(emptyForm);
  const [fieldError, setFieldError] = useState(null); // { field, error } for a field the admin can fix
  const [formError, setFormError] = useState(null); // a problem that isn't about one field
  const [saving, setSaving] = useState(false);

  // "invoke" calls getScheduleOptions in src/resolvers/index.js
  const loadOptions = useCallback(() => {
    setLoadError(null);
    invoke('getScheduleOptions')
      .then((result) => (result.error ? setLoadError(result.error) : setOptions(result)))
      .catch((error) => {
        console.error("Couldn't load the systems:", error);
        setLoadError("Couldn't load the systems. Check your connection and try again.");
      });
  }, []);

  useEffect(() => {
    loadOptions();
  }, [loadOptions]);

  // Changes the form, and clears the error shown under the field that changed
  const update = (field, changes) => {
    setForm((current) => ({ ...current, ...changes }));
    if (fieldError?.field === field) setFieldError(null);
  };

  const save = async () => {
    setSaving(true);
    setFieldError(null);
    setFormError(null);
    try {
      // "invoke" calls scheduleDowntime in src/resolvers/index.js
      const result = await invoke('scheduleDowntime', {
        name: form.name,
        systemIds: form.systems.map((option) => option.value),
        start: { date: form.startDate, time: form.startTime },
        end: { date: form.endDate, time: form.endTime },
      });
      if (result.ok) {
        await onSaved(); // the form closes here, so nothing below should run
        return;
      }
      if (result.field) setFieldError(result);
      else setFormError(result.error);
    } catch (error) {
      // Everything typed stays in the form, so the admin can just press Schedule again
      console.error("Couldn't save the planned downtime:", error);
      setFormError("Couldn't save the downtime. Check your connection and try again.");
    }
    setSaving(false);
  };

  const errorFor = (field) => (fieldError?.field === field ? fieldError.error : null);

  // The chosen systems, and the departments they reach. A department shared by two systems counts once.
  const chosenSystems = options
    ? form.systems.map((option) => options.systems.find((system) => system.id === option.value)).filter(Boolean)
    : [];
  const reachedById = new Map();
  chosenSystems.forEach((system) => system.departments.forEach((department) => reachedById.set(department.id, department)));
  const reached = [...reachedById.values()].sort((a, b) => a.name.localeCompare(b.name));
  const nobodyToReach = chosenSystems.length > 0 && reached.length === 0;
  const timesFilledIn = form.startDate && form.startTime && form.endDate && form.endTime;

  // The automatic name follows the chosen systems
  const nameHelp =
    chosenSystems.length > 0
      ? `If left empty: "${joinNames(chosenSystems.map((system) => system.name))} planned downtime".`
      : "If left empty, it's named after the chosen systems.";

  const departmentRows = reached.map((department) => ({
    key: department.id,
    cells: [
      { key: 'department', content: department.name },
      {
        key: 'coordinator',
        content: department.coordinator ? (
          // "span" avoids the extra space Jira puts above a second paragraph
          <Stack space="space.025">
            <Text as="span">{department.coordinator.name}</Text>
            {department.coordinator.extension && (
              <Text as="span" size="small" color="color.text.subtle">
                {`ext ${department.coordinator.extension}`}
              </Text>
            )}
          </Stack>
        ) : (
          'None set up'
        ),
      },
    ],
  }));

  let body = <Spinner label="Loading the systems" />;
  if (loadError) {
    body = (
      <SectionMessage appearance="error">
        <Stack space="space.150" alignInline="start">
          <Text>{loadError}</Text>
          <Button onClick={loadOptions}>Try again</Button>
        </Stack>
      </SectionMessage>
    );
  } else if (options) {
    body = (
      <Stack space="space.200">
        <Text color="color.text.subtle">Book a planned outage so departments can get ready.</Text>

        <Stack space="space.050">
          <Label labelFor="schedule-name">Name (optional)</Label>
          <Textfield
            id="schedule-name"
            value={form.name}
            isInvalid={Boolean(errorFor('name'))}
            onChange={(event) => update('name', { name: event.target.value })}
          />
          <HelperMessage>{`${nameHelp} Shown on the command board and portal banners. No patient details.`}</HelperMessage>
          {errorFor('name') && <ErrorMessage>{errorFor('name')}</ErrorMessage>}
        </Stack>

        <Stack space="space.050">
          <Label labelFor="schedule-systems">
            Systems
            <RequiredAsterisk />
          </Label>
          <Select
            inputId="schedule-systems"
            isMulti
            options={options.systems.map((system) => ({ label: system.name, value: system.id }))}
            value={form.systems}
            isInvalid={Boolean(errorFor('systems'))}
            onChange={(chosen) => update('systems', { systems: chosen ?? [] })}
          />
          {errorFor('systems') && <ErrorMessage>{errorFor('systems')}</ErrorMessage>}
        </Stack>

        <Stack space="space.050">
          <Label labelFor="schedule-start-date">
            Starts
            <RequiredAsterisk />
          </Label>
          <DateAndTime
            id="schedule-start"
            timeLabel="Start time"
            date={form.startDate}
            time={form.startTime}
            isInvalid={Boolean(errorFor('start'))}
            onDateChange={(value) => update('start', { startDate: value })}
            onTimeChange={(value) => update('start', { startTime: value })}
          />
          {errorFor('start') && <ErrorMessage>{errorFor('start')}</ErrorMessage>}
        </Stack>

        <Stack space="space.050">
          <Label labelFor="schedule-end-date">
            Ends
            <RequiredAsterisk />
          </Label>
          <DateAndTime
            id="schedule-end"
            timeLabel="End time"
            date={form.endDate}
            time={form.endTime}
            isInvalid={Boolean(errorFor('end'))}
            onDateChange={(value) => update('end', { endDate: value })}
            onTimeChange={(value) => update('end', { endTime: value })}
          />
          {errorFor('end') && <ErrorMessage>{errorFor('end')}</ErrorMessage>}
        </Stack>

        <Text size="small" color="color.text.subtle">
          {`Times are in the hospital's time zone, ${options.timeZone} (set in Fallback setup).`}
        </Text>

        {reached.length > 0 && (
          <Stack space="space.100">
            <Heading as="h3" size="small">
              {`This will reach ${countText(reached.length, 'department')}`}
            </Heading>
            <DynamicTable
              head={{
                cells: [
                  { key: 'department', content: 'Department' },
                  { key: 'coordinator', content: 'Coordinator' },
                ],
              }}
              rows={departmentRows}
            />
          </Stack>
        )}
        {nobodyToReach && (
          <SectionMessage appearance="information">
            <Text>No departments are mapped to these systems, so there is nobody to reach.</Text>
          </SectionMessage>
        )}

        {timesFilledIn && (
          <SectionMessage appearance="information">
            <Text>
              {`Departments can acknowledge in advance from the portal. Fallback starts the downtime by itself at ${form.startTime}, and recovery starts at ${form.endTime}.`}
            </Text>
          </SectionMessage>
        )}

        {formError && (
          <SectionMessage appearance="error">
            <Text>{formError}</Text>
          </SectionMessage>
        )}
      </Stack>
    );
  }

  return (
    <Modal width="medium" onClose={onClose}>
      <ModalHeader>
        <ModalTitle>Schedule downtime</ModalTitle>
      </ModalHeader>
      <ModalBody>{body}</ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>
          Cancel
        </Button>
        {/* While saving it shows a spinner and can't be pressed again */}
        <LoadingButton
          appearance="primary"
          isLoading={saving}
          isDisabled={!options || nobodyToReach}
          onClick={save}
        >
          Schedule
        </LoadingButton>
      </ModalFooter>
    </Modal>
  );
};

// ----- Cancel a scheduled downtime (task #30) -----

// "The portal banners go away, and the 3 advance acknowledgements are cleared."
const cancelText = (count) => {
  if (count === 0) return 'The portal banners go away.';
  const acknowledgements = count === 1 ? 'acknowledgement is' : 'acknowledgements are';
  return `The portal banners go away, and the ${count} advance ${acknowledgements} cleared.`;
};

// Asks before cancelling. plan is an item of the board's "upcoming" list, or the planned board's plan:
// { id, name, whenText, acknowledgedCount }.
// onCancelled runs after a successful cancel; it closes the dialog and reloads the board.
const CancelDowntimeDialog = ({ plan, onClose, onCancelled }) => {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  const cancel = async () => {
    setSaving(true);
    setError(null);
    try {
      // "invoke" calls cancelDowntime in src/resolvers/index.js
      const result = await invoke('cancelDowntime', { activationId: plan.id });
      if (result.ok) {
        await onCancelled(); // the dialog closes here, so nothing below should run
        return;
      }
      setError(result.error); // for example: it has already started
    } catch (failure) {
      console.error("Couldn't cancel the planned downtime:", failure);
      setError("Couldn't cancel the downtime. Check your connection and try again.");
    }
    setSaving(false);
  };

  return (
    <Modal width="small" onClose={onClose}>
      <ModalHeader>
        <ModalTitle>{`Cancel ${plan.name}?`}</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <Stack space="space.150">
          {/* Two downtimes can have the same name, so the date says which one */}
          <Text as="span" color="color.text.subtle">
            {plan.whenText}
          </Text>
          <Text>{cancelText(plan.acknowledgedCount)}</Text>
          <Text size="small" color="color.text.subtle">
            Scheduled downtime can't be edited. To change the times, cancel it and schedule it again.
          </Text>
          {error && (
            <SectionMessage appearance="error">
              <Text>{error}</Text>
            </SectionMessage>
          )}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>
          Keep it scheduled
        </Button>
        <LoadingButton appearance="primary" isLoading={saving} onClick={cancel}>
          Cancel downtime
        </LoadingButton>
      </ModalFooter>
    </Modal>
  );
};

// ----- Drills (task #36) -----

// "ICU has no backup coordinator. If ICU doesn't acknowledge within 10 minutes, nobody else can be asked."
// With several departments it names them all in one sentence.
const noBackupText = (names, minutes) => {
  const within = `within ${countText(minutes, 'minute')}, nobody else can be asked.`;
  return names.length === 1
    ? `${names[0]} has no backup coordinator. If ${names[0]} doesn't acknowledge ${within}`
    : `${joinNames(names)} have no backup coordinator. If they don't acknowledge ${within}`;
};

// A name with the work extension under it, for the Start drill table
const ContactCell = ({ person }) => (
  // "span" avoids the extra space Jira puts above a second paragraph
  <Stack space="space.025">
    <Text as="span">{person.name}</Text>
    {person.extension && (
      <Text as="span" size="small" color="color.text.subtle">
        {`ext ${person.extension}`}
      </Text>
    )}
  </Stack>
);

// The pop-up behind "Start drill". It loads the systems, their departments and the deadline when it opens.
// onStarted runs after a successful start; it closes the pop-up and reloads the board, which then shows the drill.
const StartDrillForm = ({ onClose, onStarted }) => {
  const [options, setOptions] = useState(null); // { ackDeadlineMinutes, anythingRunning, systems } once loaded
  const [loadError, setLoadError] = useState(null);
  const [systemId, setSystemId] = useState(null); // the chosen system, or null
  const [startError, setStartError] = useState(null);
  const [starting, setStarting] = useState(false);

  // "invoke" calls getDrillOptions in src/resolvers/index.js
  const loadOptions = useCallback(() => {
    setLoadError(null);
    return invoke('getDrillOptions')
      .then((result) => (result.error ? setLoadError(result.error) : setOptions(result)))
      .catch((error) => {
        console.error("Couldn't load the systems:", error);
        setLoadError("Couldn't load the systems. Check your connection and try again.");
      });
  }, []);

  useEffect(() => {
    loadOptions();
  }, [loadOptions]);

  const start = async () => {
    setStarting(true);
    setStartError(null);
    try {
      // "invoke" calls startDrill in src/resolvers/index.js
      const result = await invoke('startDrill', { systemId });
      if (result.ok) {
        await onStarted(); // the pop-up closes here, so nothing below should run
        return;
      }
      setStartError(result.error);
      // Something may have started while this was open: reload, so Start drill turns off with the reason
      await loadOptions();
    } catch (error) {
      console.error("Couldn't start the drill:", error);
      setStartError('Check your connection and try again.');
    }
    setStarting(false);
  };

  const system = options?.systems.find((item) => item.id === systemId);
  const departments = system?.departments ?? [];
  const noBackupNames = departments.filter((department) => !department.backup).map((department) => department.name);

  // Why Start drill is turned off, shown next to it
  let offReason = '';
  if (options?.anythingRunning) offReason = 'Turned off: one drill or outage at a time.';
  else if (system && departments.length === 0) offReason = 'Turned off: no departments to reach.';

  const departmentRows = departments.map((department) => ({
    key: department.id,
    cells: [
      { key: 'department', content: <Text weight="bold">{department.name}</Text> },
      {
        key: 'coordinator',
        content: department.coordinator ? <ContactCell person={department.coordinator} /> : 'None set up',
      },
      {
        key: 'backup',
        // Written in capitals, because this Lozenge doesn't change the case by itself
        content: department.backup ? (
          <ContactCell person={department.backup} />
        ) : (
          <Lozenge appearance="inprogress">NO BACKUP</Lozenge>
        ),
      },
    ],
  }));

  let body = <Spinner label="Loading the systems" />;
  if (loadError) {
    body = (
      <SectionMessage appearance="error">
        <Stack space="space.150" alignInline="start">
          <Text>{loadError}</Text>
          <Button onClick={loadOptions}>Try again</Button>
        </Stack>
      </SectionMessage>
    );
  } else if (options) {
    body = (
      <Stack space="space.200">
        <Text>Practice only. Every screen and portal banner shows DRILL, and Fallback won't comment on incidents.</Text>

        <Stack space="space.050">
          <Label labelFor="drill-system">
            System
            <RequiredAsterisk />
          </Label>
          <Select
            inputId="drill-system"
            options={options.systems.map((item) => ({ label: item.name, value: item.id }))}
            value={system ? { label: system.name, value: system.id } : null}
            onChange={(chosen) => {
              setSystemId(chosen?.value ?? null);
              setStartError(null);
            }}
          />
        </Stack>

        {departments.length > 0 && (
          <Stack space="space.100">
            <Heading as="h3" size="small">
              {`This drill will reach ${countText(departments.length, 'department')}`}
            </Heading>
            <DynamicTable
              head={{
                cells: [
                  { key: 'department', content: 'Department' },
                  { key: 'coordinator', content: 'Coordinator' },
                  { key: 'backup', content: 'Backup' },
                ],
              }}
              rows={departmentRows}
            />
          </Stack>
        )}
        {noBackupNames.length > 0 && (
          <SectionMessage appearance="information">
            <Text>{noBackupText(noBackupNames, options.ackDeadlineMinutes)}</Text>
          </SectionMessage>
        )}
        {departments.length > 0 && (
          <Text size="small" color="color.text.subtle">
            {`Each department has ${countText(options.ackDeadlineMinutes, 'minute')} to acknowledge (set in Fallback setup). The drill runs until someone presses End drill.`}
          </Text>
        )}

        {system && departments.length === 0 && (
          <SectionMessage appearance="information">
            <Text>
              {`No departments are mapped to ${system.name} yet, so a drill wouldn't reach anyone. Map departments to it in Fallback setup first.`}
            </Text>
          </SectionMessage>
        )}

        {startError && (
          <SectionMessage appearance="error">
            <Text>{`Couldn't start the drill. ${startError}`}</Text>
          </SectionMessage>
        )}
      </Stack>
    );
  }

  return (
    <Modal width="medium" onClose={onClose}>
      <ModalHeader>
        <ModalTitle>Start a drill</ModalTitle>
      </ModalHeader>
      <ModalBody>{body}</ModalBody>
      <ModalFooter>
        <Box xcss={footerRow}>
          <Inline spread="space-between" alignBlock="center" space="space.100" shouldWrap>
            <Text size="small" color="color.text.subtle">
              {offReason}
            </Text>
            <Inline space="space.100">
              <Button appearance="subtle" onClick={onClose}>
                Cancel
              </Button>
              {/* While starting it shows a spinner and can't be pressed again */}
              <LoadingButton
                appearance="primary"
                isLoading={starting}
                isDisabled={!system || departments.length === 0 || options.anythingRunning}
                onClick={start}
              >
                Start drill
              </LoadingButton>
            </Inline>
          </Inline>
        </Box>
      </ModalFooter>
    </Modal>
  );
};

// Asks before ending a drill. board is the command board of the running drill.
// onEnded runs after it ends; it closes the dialog and reloads the board, which then shows practice recovery.
const EndDrillDialog = ({ board, onClose, onEnded }) => {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(null);

  // Stood-down departments get no back-entry task, so they aren't counted
  const reached = board.departments.filter((department) => department.status !== 'stood down');
  const notYet = reached.filter((department) => department.status !== 'acknowledged').map((department) => department.name);
  const total = countText(reached.length, 'department');
  const who = reached.length === 1 ? 'The department gets' : `Each of the ${total} gets`;
  const stillMissing = notYet.length === 0 ? '' : ` ${joinNames(notYet)} ${notYet.length === 1 ? "hasn't" : "haven't"}.`;

  const end = async () => {
    setSaving(true);
    setError(null);
    try {
      // "invoke" calls endDrill in src/resolvers/index.js
      const result = await invoke('endDrill', { activationId: board.activation.id });
      if (result.ok) {
        await onEnded(); // the dialog closes here, so nothing below should run
        return;
      }
      setError(result.error);
    } catch (failure) {
      console.error("Couldn't end the drill:", failure);
      setError("Couldn't end the drill. Check your connection and try again.");
    }
    setSaving(false);
  };

  return (
    <Modal width="small" onClose={onClose}>
      <ModalHeader>
        <ModalTitle>End the drill?</ModalTitle>
      </ModalHeader>
      <ModalBody>
        <Stack space="space.150">
          <Text>
            {`Practice recovery starts next. ${who} a back-entry task, logged as counts, due within ${countText(board.backEntryDeadlineHours, 'hour')}.`}
          </Text>
          <SectionMessage appearance="information">
            <Text>{`${reached.length - notYet.length} of ${total} acknowledged.${stillMissing}`}</Text>
          </SectionMessage>
          {error && (
            <SectionMessage appearance="error">
              <Text>{error}</Text>
            </SectionMessage>
          )}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button appearance="subtle" onClick={onClose}>
          Keep running
        </Button>
        <LoadingButton appearance="primary" isLoading={saving} onClick={end}>
          End drill
        </LoadingButton>
      </ModalFooter>
    </Modal>
  );
};

// ----- Upcoming planned downtime (task #30) -----

const UpcomingPlan = ({ plan, isAdmin, onView, onCancel }) => (
  <Box xcss={upcomingBox}>
    <Stack space="space.100">
      {/* On a narrow screen the badge wraps under the name instead of sticking out */}
      <Inline spread="space-between" alignBlock="center" space="space.100" rowSpace="space.050" shouldWrap>
        <Text weight="bold">{plan.name}</Text>
        <PlannedBadge />
      </Inline>
      {/* "span" avoids the extra space Jira puts above a second paragraph */}
      <Text as="span" size="small" color="color.text.subtle">
        {`${plan.whenText} · ${countText(plan.departmentCount, 'department')}`}
      </Text>
      {/* One segment per department; those that acknowledged in advance are filled in */}
      <Inline space="space.050">
        {Array.from({ length: plan.departmentCount }, (_, index) => (
          <Box key={index} xcss={index < plan.acknowledgedCount ? advanceSegment : notYetSegment} />
        ))}
      </Inline>
      <Inline spread="space-between" alignBlock="center" space="space.100" shouldWrap>
        <Text size="small">
          {plan.isCancelling
            ? `Cancelling didn't finish. ${isAdmin ? 'Press Cancel downtime to try again.' : 'A Jira admin can try again.'}`
            : `${plan.acknowledgedCount} of ${plan.departmentCount} acknowledged in advance`}
        </Text>
        <Inline space="space.100">
          {/* Not on one stuck as "cancelling": it is only waiting for the cancel to finish */}
          {!plan.isCancelling && <Button onClick={() => onView(plan.id)}>View</Button>}
          {isAdmin && (
            <Button appearance="subtle" onClick={() => onCancel(plan)}>
              Cancel downtime
            </Button>
          )}
        </Inline>
      </Inline>
    </Stack>
  </Box>
);

// Soonest first (the backend sorts them). Everyone who can open the board sees it and can View;
// only admins can cancel.
const UpcomingCard = ({ upcoming, isAdmin, onView, onCancel }) => (
  <Box xcss={whiteCard}>
    <Stack space="space.150">
      <Heading as="h2" size="small">
        Upcoming planned downtime
      </Heading>
      {upcoming.map((plan) => (
        <UpcomingPlan key={plan.id} plan={plan} isAdmin={isAdmin} onView={onView} onCancel={onCancel} />
      ))}
    </Stack>
  </Box>
);

// ----- The page -----

const App = () => {
  const [board, setBoard] = useState(null); // the last data that loaded, or null before the first load
  const [failed, setFailed] = useState(false); // true when the last load didn't work
  const [isAdmin, setIsAdmin] = useState(false); // hides admin buttons until Jira says yes
  const [chosenId, setChosenId] = useState(null); // the department picked with "View procedure"
  const [ack, setAck] = useState(null); // the last Acknowledge press and its result (see isSavingFor)
  const [editing, setEditing] = useState(null); // the open back-entry pop-up (see RecoveryModal), or null
  // What is typed in the pop-up. A "ref" is remembered without redrawing the page.
  const counts = useRef({ formsEntered: '', formsTotal: '' });
  const [isScheduleOpen, setIsScheduleOpen] = useState(false); // the Schedule downtime form
  const [cancelPlan, setCancelPlan] = useState(null); // the planned downtime whose Cancel dialog is open
  const [viewingPlanId, setViewingPlanId] = useState(null); // the planned downtime opened with View, or null
  const [isStartDrillOpen, setIsStartDrillOpen] = useState(false); // the Start drill pop-up
  const [isEndDrillOpen, setIsEndDrillOpen] = useState(false); // the End drill dialog
  // Counts the loads, so an older answer that arrives after a newer one is ignored.
  // A "ref" is remembered between redraws without causing one.
  const loadCount = useRef(0);

  // Asked once when the page opens, not on every refresh.
  // If Jira can't answer, the admin buttons stay hidden but the board still works.
  useEffect(() => {
    invoke('checkAdmin')
      .then((result) => setIsAdmin(result.isAdmin))
      .catch((error) => console.error("Couldn't check Jira admin permission:", error));
  }, []);

  // "invoke" calls getCommandBoard in src/resolvers/index.js.
  // While a planned downtime is open, it also asks for its planned board.
  const load = useCallback(() => {
    loadCount.current += 1;
    const thisLoad = loadCount.current;
    return invoke('getCommandBoard', { planId: viewingPlanId })
      .then((result) => {
        if (thisLoad !== loadCount.current) return; // a newer load has started since
        setBoard(result);
        setFailed(false);
        // It was cancelled, or a downtime or drill is now active: show the normal or live board
        if (viewingPlanId && !result.plan) setViewingPlanId(null);
      })
      .catch((error) => {
        if (thisLoad !== loadCount.current) return;
        console.error("Couldn't load the command board:", error);
        setFailed(true);
      });
  }, [viewingPlanId]);

  // Runs again when a planned downtime is opened or closed, so its board loads straight away
  useEffect(() => {
    load();
    // Keeps refreshing after a failed load too, so the board comes back by itself
    const timer = setInterval(load, 30 * 1000); // every 30 seconds
    return () => clearInterval(timer); // stop refreshing when the page closes
  }, [load]);

  // Opens a planned downtime's board, starting with no department selected and no old message
  const openPlan = (planId) => {
    setViewingPlanId(planId);
    setChosenId(null);
    setAck(null);
  };

  const tryAgain = () => {
    setFailed(false);
    setBoard(null); // shows the spinner while it loads
    load();
  };

  // Records an acknowledgement for a department that phoned in.
  // from is where it was pressed ('card' or 'strip'), so the result shows there.
  const acknowledge = async (departmentId, from) => {
    setChosenId(departmentId); // keeps it selected, so its result stays in view after the reload
    setAck({ departmentId, from, state: 'saving' });
    try {
      // "invoke" calls acknowledge in src/resolvers/index.js. On the planned board it is saved as "in advance".
      // The plan comes first: during recovery the board has both, and the planned board is the one showing.
      const activationId = board.plan?.id ?? board.activation.id;
      const result = await invoke('acknowledge', { activationId, departmentId });
      // Reload first, so the button only comes back once the board shows the new state
      await load();
      if (result.error) {
        setAck({ departmentId, from, state: 'refused', text: result.error });
      } else if (result.alreadyAcknowledged) {
        const { by, time } = result.alreadyAcknowledged;
        setAck({ departmentId, from, state: 'beaten', text: `${by} acknowledged at ${time}, just before you.` });
      } else {
        setAck(null);
      }
    } catch (error) {
      console.error("Couldn't save the acknowledgement:", error);
      setAck({
        departmentId,
        from,
        state: 'failed',
        text: "Couldn't save the acknowledgement. Check your connection and try again.",
      });
    }
  };

  // Opens the Update pop-up with the counts saved so far (empty if nothing was logged yet)
  const openUpdate = (task) => {
    counts.current = {
      formsEntered: task.formsEntered === null ? '' : String(task.formsEntered),
      formsTotal: task.formsTotal === null ? '' : String(task.formsTotal),
    };
    setEditing({ task, isSaving: false, error: null });
  };

  // Saves the counts in the pop-up. It closes once saved; otherwise the message shows in it.
  const saveRecovery = async () => {
    setEditing({ ...editing, isSaving: true, error: null });
    try {
      // "invoke" calls logRecovery in src/resolvers/index.js
      const result = await invoke('logRecovery', {
        activationId: board.activation.id,
        departmentId: editing.task.id,
        formsEntered: counts.current.formsEntered,
        formsTotal: counts.current.formsTotal,
      });
      await load();
      setEditing(result.error ? { ...editing, isSaving: false, error: result.error } : null);
    } catch (error) {
      console.error("Couldn't save the back-entry counts:", error);
      setEditing({ ...editing, isSaving: false, error: "Couldn't save. Check your connection and try again." });
    }
  };

  // The full error is only for the very first load. Later failures keep the last good board.
  if (failed && !board) {
    return (
      <Page>
        <Header activation={null} isAdmin={false} />
        <SectionMessage appearance="error">
          <Stack space="space.150" alignInline="start">
            <Text>Couldn't load the command board. Check your connection and try again.</Text>
            <Button onClick={tryAgain}>Try again</Button>
          </Stack>
        </SectionMessage>
      </Page>
    );
  }

  if (!board) {
    return (
      <Page>
        <Header activation={null} isAdmin={false} />
        <Spinner size="large" label="Loading the command board" />
      </Page>
    );
  }

  // Shown at the top of the board when a refresh fails; it goes away at the next successful load
  const refreshWarning = failed && (
    <SectionMessage appearance="warning">
      <Text>{`Couldn't refresh. Showing the board from ${board.loadedTime}. Trying again every 30 seconds.`}</Text>
    </SectionMessage>
  );

  // The pop-ups. They are part of every page layout below. The fixed key lets React see they are
  // the same pop-ups in every layout, so an open form isn't lost if a downtime starts while someone types.
  const dialogs = (
    <React.Fragment key="dialogs">
      <ModalTransition>
        {isScheduleOpen && (
          <ScheduleForm
            onClose={() => setIsScheduleOpen(false)}
            onSaved={async () => {
              setIsScheduleOpen(false);
              await load();
            }}
          />
        )}
      </ModalTransition>
      <ModalTransition>
        {cancelPlan && (
          <CancelDowntimeDialog
            plan={cancelPlan}
            onClose={() => setCancelPlan(null)}
            onCancelled={async () => {
              setCancelPlan(null);
              await load();
            }}
          />
        )}
      </ModalTransition>
      <ModalTransition>
        {isStartDrillOpen && (
          <StartDrillForm
            onClose={() => setIsStartDrillOpen(false)}
            onStarted={async () => {
              setIsStartDrillOpen(false);
              await load();
            }}
          />
        )}
      </ModalTransition>
      <ModalTransition>
        {/* Only while the board still shows a drill, so it closes if the drill is gone */}
        {isEndDrillOpen && board.activation?.type === 'drill' && (
          <EndDrillDialog
            board={board}
            onClose={() => setIsEndDrillOpen(false)}
            onEnded={async () => {
              setIsEndDrillOpen(false);
              await load();
            }}
          />
        )}
      </ModalTransition>
    </React.Fragment>
  );

  // ----- Planned board (task #30) -----
  // A scheduled downtime opened with View. The backend only sends it while nothing is active
  // (nothing at all, or a downtime in recovery).
  const plan = viewingPlanId && board.plan?.id === viewingPlanId ? board.plan : null;
  if (plan) {
    // Nothing is ever overdue before it starts, so there are only two lanes
    const planWaiting = plan.departments.filter((department) => department.status !== 'acknowledged');
    const planAcknowledged = plan.departments.filter((department) => department.status === 'acknowledged');
    // Until someone presses "View procedure": the first department that hasn't acknowledged
    const planSelected =
      plan.departments.find((department) => department.id === chosenId) ?? planWaiting[0] ?? plan.departments[0];

    return (
      <Page>
        {refreshWarning}
        <Header
          activation={null}
          isAdmin={isAdmin}
          isPlanned
          onBack={() => setViewingPlanId(null)}
          onCancelPlan={() => setCancelPlan(plan)}
        />
        <PlannedBanner plan={plan} waiting={planWaiting} acknowledged={planAcknowledged} />
        <Inline space="space.200" alignBlock="stretch" shouldWrap>
          <Lane
            title="Not acknowledged yet"
            badgeAppearance="primary"
            departments={planWaiting}
            emptyText="Everyone has acknowledged."
            minutesLate={0}
            selectedId={planSelected?.id}
            onView={setChosenId}
            ack={ack}
            onAcknowledge={acknowledge}
          />
          <Lane
            title="Acknowledged in advance"
            badgeAppearance="success"
            departments={planAcknowledged}
            emptyText="Nobody has acknowledged yet."
            minutesLate={0}
            selectedId={planSelected?.id}
            onView={setChosenId}
            ack={ack}
            onAcknowledge={acknowledge}
            isWide
          />
        </Inline>
        {/* Same as the live board: on a phone the selected department comes first */}
        <Inline space="space.200" alignBlock="stretch" shouldWrap>
          {planSelected && (
            <SelectedDepartment department={planSelected} minutesLate={0} ack={ack} onAcknowledge={acknowledge} />
          )}
          <Box xcss={logCardStyle}>
            <ActivityLog events={plan.events} />
          </Box>
        </Inline>
        {dialogs}
      </Page>
    );
  }

  if (!board.activation) {
    return (
      <Page>
        {refreshWarning}
        <Header
          activation={null}
          isAdmin={isAdmin}
          anythingRunning={board.anythingRunning}
          onSchedule={() => setIsScheduleOpen(true)}
          onStartDrill={() => setIsStartDrillOpen(true)}
        />
        <Box xcss={whiteCard}>
          <Text>No active downtime</Text>
        </Box>
        {board.upcoming.length > 0 && (
          <UpcomingCard upcoming={board.upcoming} isAdmin={isAdmin} onView={openPlan} onCancel={setCancelPlan} />
        )}
        {dialogs}
      </Page>
    );
  }

  if (board.activation.status === 'recovering') {
    return (
      <Page>
        {refreshWarning}
        <Header activation={board.activation} isAdmin={isAdmin} onSchedule={() => setIsScheduleOpen(true)} />
        <Recovery board={board} onUpdate={openUpdate} />
        {board.upcoming.length > 0 && (
          <UpcomingCard upcoming={board.upcoming} isAdmin={isAdmin} onView={openPlan} onCancel={setCancelPlan} />
        )}
        <ModalTransition>
          {editing && (
            <RecoveryModal editing={editing} setEditing={setEditing} counts={counts} onSave={saveRecovery} />
          )}
        </ModalTransition>
        {dialogs}
      </Page>
    );
  }

  // Stood-down departments aren't counted anywhere except their own group
  const active = board.departments.filter((department) => department.status !== 'stood down');
  const stoodDown = board.departments.filter((department) => department.status === 'stood down');
  const overdue = active.filter((department) => department.status === 'overdue');
  const waiting = active.filter((department) => department.status === 'waiting');
  const acknowledged = active.filter((department) => department.status === 'acknowledged');

  // Every department has the same deadline, so they are all equally late
  const { minutesLate } = board;

  // Until someone presses "View procedure": the first overdue department, else the first waiting one
  const selected =
    active.find((department) => department.id === chosenId) ?? overdue[0] ?? waiting[0] ?? active[0];

  return (
    <Page>
      {refreshWarning}
      <Header activation={board.activation} isAdmin={isAdmin} onEndDrill={() => setIsEndDrillOpen(true)} />
      <Banner board={board} active={active} overdue={overdue} waiting={waiting} acknowledged={acknowledged} />
      <Inline space="space.200" alignBlock="stretch" shouldWrap>
        <Lane
          title="Overdue · call now"
          badgeAppearance="important"
          departments={overdue}
          emptyText="Nobody is overdue."
          minutesLate={minutesLate}
          selectedId={selected?.id}
          onView={setChosenId}
          ack={ack}
          onAcknowledge={acknowledge}
        />
        <Lane
          title="Waiting"
          badgeAppearance="primary"
          departments={waiting}
          emptyText="Nobody still waiting"
          emptyDetail="Each department has acknowledged or gone overdue."
          minutesLate={minutesLate}
          selectedId={selected?.id}
          onView={setChosenId}
          ack={ack}
          onAcknowledge={acknowledge}
        />
        <Lane
          title="Acknowledged"
          badgeAppearance="success"
          departments={acknowledged}
          emptyText="No acknowledgements yet."
          minutesLate={minutesLate}
          selectedId={selected?.id}
          onView={setChosenId}
          ack={ack}
          onAcknowledge={acknowledge}
        />
      </Inline>
      {/* "stretch" keeps both cards the same height. On a phone the selected department comes first. */}
      <Inline space="space.200" alignBlock="stretch" shouldWrap>
        {selected && (
          <SelectedDepartment
            department={selected}
            minutesLate={minutesLate}
            ack={ack}
            onAcknowledge={acknowledge}
          />
        )}
        <Box xcss={logCardStyle}>
          <ActivityLog events={board.events} />
        </Box>
      </Inline>
      <StoodDownGroup departments={stoodDown} />
      {dialogs}
    </Page>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);
