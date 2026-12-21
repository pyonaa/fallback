// The readiness report (task #37): how one drill went, compared with the last drill of the same system.
// The data comes from getReadinessReport in src/resolvers/report.js, ready to show.
// It loads once when it opens, with no automatic refresh.
// Under the findings, Jira admins can create the improvement plan in Jira (Close the Gaps, task #54).
// Above the findings, a card shows how many of the last drill's improvement tasks are fixed (task #55).

import React, { useCallback, useEffect, useState } from 'react';
import { Box, Button, Heading, Inline, Lozenge, SectionMessage, Spinner, Stack, Text, xcss } from '@forge/react';
import { invoke, router } from '@forge/bridge';
import { BlueTile, EventList, Page, StateBadge, WhiteTile, bannerStyle, tilePair, whiteCard } from './board-parts';

// ----- Styles -----

// The two white cards share a row evenly. On a phone (below 480 px) each takes the full width.
const reportCard = xcss({
  backgroundColor: 'elevation.surface',
  borderRadius: 'radius.xlarge', // about 12 px
  flexGrow: 1,
  width: '100%',
  padding: 'space.200',
  '@media (min-width: 30rem)': { width: '0', minWidth: '300px', padding: 'space.300' },
});

// A bar's colour says if the department was on time. Its width is added for each department (see DepartmentRow).
const barBase = { height: '8px', borderRadius: 'radius.full' };
const onTimeBar = { ...barBase, backgroundColor: 'color.background.success.bold' };
const lateBar = { ...barBase, backgroundColor: 'color.background.danger.bold' };

// The findings card: a brighter blue than the navy banner, with the same padding and corners
const findingsCardStyle = xcss({
  backgroundColor: 'color.background.brand.bold',
  padding: 'space.200',
  borderRadius: 'radius.xlarge', // about 12 px
  '@media (min-width: 30rem)': { padding: 'space.300' },
});

// The "Gaps from the last drill" card: pale blue, with the same padding and corners as the findings card
const gapsCardStyle = xcss({
  backgroundColor: 'color.background.accent.blue.subtlest',
  padding: 'space.200',
  borderRadius: 'radius.xlarge', // about 12 px
  '@media (min-width: 30rem)': { padding: 'space.300' },
});

// Its bar's segments, the same size as the command board's: dark blue for a fixed task, pale blue for the others
const segmentSize = { flexGrow: 1, width: '0', height: '6px', borderRadius: 'radius.full' };
const fixedSegment = xcss({ ...segmentSize, backgroundColor: 'color.background.brand.bold' });
const notFixedSegment = xcss({ ...segmentSize, backgroundColor: 'color.background.accent.blue.subtler' });

// One finding: a white box with a thin grey edge. On a phone (below 480 px) it takes the full width.
// On a wider screen each box is at least 40% wide, so two fit in a row but never three.
const findingBox = xcss({
  backgroundColor: 'elevation.surface',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
  borderRadius: 'radius.large',
  padding: 'space.200',
  flexGrow: 1,
  width: '100%',
  '@media (min-width: 30rem)': { width: '0', minWidth: '40%' },
});

// ----- Header -----

// summary is missing until the report has loaded. Without onBack there is no button.
const ReportHeader = ({ summary, onBack }) => (
  <Inline spread="space-between" alignBlock="start" space="space.150" shouldWrap>
    <Stack space="space.050">
      <Inline space="space.150" alignBlock="center">
        <Heading as="h1">Readiness report</Heading>
        <StateBadge isDrill />
      </Inline>
      {summary && <Text color="color.text.subtle">{summary}</Text>}
    </Stack>
    {onBack && (
      <Button appearance="subtle" onClick={onBack}>
        Back to command board
      </Button>
    )}
  </Inline>
);

// ----- Number tiles -----

// A small line in a blue tile. "span" avoids the extra space Jira puts above a second paragraph.
const TileLine = ({ children }) => (
  <Text as="span" size="small" color="color.text.inverse">
    {children}
  </Text>
);

// The navy banner's four tiles, in two pairs like the command board's, so a phone shows them two by two.
// "compare" is null when there is no last drill, or it doesn't have that number.
const ReportTiles = ({ report }) => {
  const { overdue, coverage, median, recovery } = report;
  return (
    <Box xcss={bannerStyle}>
      {/* "stretch" makes the tiles the same height */}
      <Inline space="space.150" alignBlock="stretch" shouldWrap>
        <Box xcss={tilePair}>
          <Inline space="space.150" alignBlock="stretch">
            <WhiteTile
              label="Overdue departments"
              color="color.text.danger"
              count={overdue.count}
              detail={overdue.names}
              note={overdue.compare}
            />
            <BlueTile label="Coverage" value={coverage.value}>
              <TileLine>{coverage.detail}</TileLine>
              {coverage.compare && <TileLine>{coverage.compare}</TileLine>}
            </BlueTile>
          </Inline>
        </Box>
        <Box xcss={tilePair}>
          <Inline space="space.150" alignBlock="stretch">
            {/* value is null when nobody acknowledged, so there is no number to explain */}
            <BlueTile label="Median response" value={median.value ?? '–'}>
              <TileLine>{median.value ? median.detail : 'Nobody acknowledged'}</TileLine>
              {median.value && <TileLine>Leaves out departments that never acknowledged.</TileLine>}
              {median.compare && <TileLine>{median.compare}</TileLine>}
            </BlueTile>
            <BlueTile label="Recovery time" value={recovery.value}>
              <TileLine>{recovery.detail}</TileLine>
              {recovery.compare && <TileLine>{recovery.compare}</TileLine>}
            </BlueTile>
          </Inline>
        </Box>
      </Inline>
    </Box>
  );
};

// ----- Gaps from the last drill -----

// The tag on the right of each task row. Written in capitals, because Lozenge doesn't change the case by itself.
const GAP_TAGS = {
  done: { label: 'DONE', appearance: 'success' },
  open: { label: 'STILL OPEN', appearance: 'default' },
  unknown: { label: "CAN'T CHECK", appearance: 'default' },
};

// How many of the last drill's improvement tasks are fixed now. gaps comes from loadGaps in
// src/resolvers/report.js: either failedText, or the count, a segment bar and one row per task.
const GapsCard = ({ gaps }) => {
  const title = (
    <Heading as="h2" size="small">
      Gaps from the last drill
    </Heading>
  );

  // Jira gave back none of the tasks, so there is nothing to count
  if (gaps.failedText) {
    return (
      <Box xcss={gapsCardStyle}>
        <Stack space="space.050">
          {title}
          <Text as="span">{gaps.failedText}</Text>
        </Stack>
      </Box>
    );
  }

  return (
    <Box xcss={gapsCardStyle}>
      <Stack space="space.200">
        {title}
        <Stack space="space.100">
          <Inline space="space.100" alignBlock="baseline" shouldWrap>
            <Heading as="span" size="large">
              {gaps.countText}
            </Heading>
            <Text as="span">{gaps.sinceText}</Text>
          </Inline>
          {/* One segment per task; the first fixedCount are filled in */}
          <Inline space="space.050">
            {gaps.items.map((item, index) => (
              <Box key={item.n} xcss={index < gaps.fixedCount ? fixedSegment : notFixedSegment} />
            ))}
          </Inline>
        </Stack>
        <Box xcss={whiteCard}>
          <Stack space="space.150">
            {gaps.items.map((item) => {
              const tag = GAP_TAGS[item.status];
              return (
                <Inline key={item.n} spread="space-between" alignBlock="center" space="space.100" shouldWrap>
                  <Inline space="space.050" alignBlock="center" shouldWrap>
                    {/* Opens the task in Jira, like the key in a finding box */}
                    <Button appearance="link" spacing="none" onClick={() => router.navigate(`/browse/${item.taskKey}`)}>
                      {item.taskKey}
                    </Button>
                    <Text as="span">{`· ${item.label}`}</Text>
                  </Inline>
                  <Lozenge appearance={tag.appearance}>{tag.label}</Lozenge>
                </Inline>
              );
            })}
          </Stack>
        </Box>
      </Stack>
    </Box>
  );
};

// ----- Findings -----

// The coloured tag for each type of finding. Written in capitals, because Lozenge doesn't change the case by itself.
const FINDING_TAGS = {
  late: { label: 'LATE', appearance: 'removed' },
  'never-acknowledged': { label: 'NEVER ACKNOWLEDGED', appearance: 'removed' },
  'no-backup': { label: 'NO BACKUP', appearance: 'inprogress' },
  'outdated-procedure': { label: 'OUTDATED PROCEDURE', appearance: 'inprogress' },
};

const FindingBox = ({ finding }) => {
  const tag = FINDING_TAGS[finding.type];
  return (
    <Box xcss={findingBox}>
      {/* "start" keeps the tag as wide as its text */}
      <Stack space="space.100" alignInline="start">
        <Lozenge appearance={tag.appearance}>{tag.label}</Lozenge>
        <Text as="span" weight="bold">
          {finding.departmentName}
        </Text>
        <Text as="span">{finding.text}</Text>
        {/* Once the improvement plan exists, the finding's Jira task opens from here */}
        {finding.jiraTaskKey && (
          <Button appearance="link" spacing="none" onClick={() => router.navigate(`/browse/${finding.jiraTaskKey}`)}>
            {finding.jiraTaskKey}
          </Button>
        )}
      </Stack>
    </Box>
  );
};

// The improvement plan, under the finding boxes. plan comes from loadPlan in src/resolvers/report.js:
// either doneText once every task exists, or a button (Jira admins only) and a line under it.
// onCreated reloads the report, so the boxes show the keys of the tasks that were created.
const ImprovementPlan = ({ activationId, plan, onCreated }) => {
  const [isCreating, setIsCreating] = useState(false);
  const [message, setMessage] = useState(null); // { text, isInformation } after a press that didn't finish

  const create = () => {
    setIsCreating(true);
    setMessage(null);
    // "invoke" calls createImprovementPlan in src/resolvers/report.js
    invoke('createImprovementPlan', { activationId })
      .then((result) => {
        if (result.error) setMessage({ text: result.error, isInformation: result.isInformation });
        return onCreated(); // even after a failure, some tasks may have been created
      })
      .catch((error) => {
        console.error("Couldn't create the improvement plan:", error);
        setMessage({ text: "Couldn't create every task. Check your connection, then press the button again." });
      })
      .finally(() => setIsCreating(false));
  };

  if (plan.doneText) {
    return (
      <Inline space="space.150" alignBlock="center" shouldWrap>
        <Text as="span" weight="bold">
          {plan.doneText}
        </Text>
        <Button onClick={() => router.navigate(`/browse/${plan.reviewTaskKey}`)}>Open review task</Button>
      </Inline>
    );
  }

  return (
    <Stack space="space.100">
      {message && (
        <SectionMessage appearance={message.isInformation ? 'information' : 'error'}>
          <Text>{message.text}</Text>
        </SectionMessage>
      )}
      {/* "start" keeps the button as wide as its text */}
      <Stack space="space.050" alignInline="start">
        {plan.showButton && (
          <Button appearance="primary" isDisabled={!plan.canCreate || isCreating} onClick={create}>
            {isCreating ? 'Creating tasks...' : plan.buttonLabel}
          </Button>
        )}
        <Text as="span" size="small" color="color.text.subtle">
          {plan.detail}
        </Text>
      </Stack>
    </Stack>
  );
};

// What went wrong in the drill: a blue card with a white panel of boxes. Without findings there is no panel.
// plan, activationId and onPlanCreated are for the improvement plan under the boxes (see ImprovementPlan).
const Findings = ({ findings, plan, activationId, onPlanCreated }) => (
  <Box xcss={findingsCardStyle}>
    <Stack space="space.200">
      <Stack space="space.050">
        <Heading as="h2" size="small" color="color.text.inverse">
          {findings.title}
        </Heading>
        <Text as="span" color="color.text.inverse">
          {findings.detail}
        </Text>
      </Stack>
      {findings.items.length > 0 && (
        <Box xcss={whiteCard}>
          <Stack space="space.200">
            {/* "stretch" makes the boxes in a row the same height */}
            <Inline space="space.150" alignBlock="stretch" shouldWrap>
              {findings.items.map((finding) => (
                <FindingBox key={finding.n} finding={finding} />
              ))}
            </Inline>
            <ImprovementPlan activationId={activationId} plan={plan} onCreated={onPlanCreated} />
          </Stack>
        </Box>
      )}
    </Stack>
  </Box>
);

// ----- Time to acknowledge -----

// One department: its name and time, a bar, and who acknowledged and how.
// responseMinutes is null if it never acknowledged: red text and no bar.
const DepartmentRow = ({ department, scaleMinutes }) => {
  const { name, responseMinutes, timeText, isLate, who } = department;
  const neverAcknowledged = responseMinutes === null;
  const width = `${(responseMinutes / scaleMinutes) * 100}%`;
  return (
    <Stack space="space.050">
      <Inline spread="space-between" alignBlock="center" space="space.100" shouldWrap>
        <Text as="span" weight="bold">
          {name}
        </Text>
        <Text as="span" color={neverAcknowledged ? 'color.text.danger' : 'color.text'}>
          {timeText}
        </Text>
      </Inline>
      {!neverAcknowledged && <Box xcss={xcss({ ...(isLate ? lateBar : onTimeBar), width })} />}
      <Text as="span" size="small" color="color.text.subtle">
        {who}
      </Text>
    </Stack>
  );
};

const TimeToAcknowledge = ({ report }) => (
  <Stack space="space.200">
    <Stack space="space.050">
      <Heading as="h2" size="small">
        Time to acknowledge
      </Heading>
      <Text as="span" color="color.text.subtle">
        {report.deadlineText}
      </Text>
    </Stack>
    {report.departments.map((department) => (
      <DepartmentRow key={department.id} department={department} scaleMinutes={report.scaleMinutes} />
    ))}
    <Text as="span" size="small" color="color.text.subtle">
      {`Bars run from 0 to ${report.scaleMinutes} minutes. Green means on time; red means late.`}
    </Text>
  </Stack>
);

// ----- Past drills -----

// The command board shows this card while nothing is active. It lists the newest 5 drills that have ended.
// onOpen(drillId) opens that drill's report. Nothing shows while it loads.
export const PastDrills = ({ onOpen }) => {
  const [drills, setDrills] = useState(null); // null means "still loading"
  const [failed, setFailed] = useState(false); // true when the list couldn't be loaded

  // "invoke" calls listPastDrills in src/resolvers/report.js.
  // If it fails, the card says so and the rest of the board still works.
  useEffect(() => {
    invoke('listPastDrills')
      .then((result) => setDrills(result.drills))
      .catch((error) => {
        console.error("Couldn't load the past drills:", error);
        setFailed(true);
      });
  }, []);

  if (failed) {
    return (
      <SectionMessage appearance="error">
        <Text>Couldn't load past drills. Reload the page to try again.</Text>
      </SectionMessage>
    );
  }
  if (!drills) return null;
  return (
    <Box xcss={whiteCard}>
      <Stack space="space.150">
        <Inline space="space.100" alignBlock="center">
          <Heading as="h2" size="small">
            Past drills
          </Heading>
          {drills.length > 0 && <StateBadge isDrill />}
        </Inline>
        {drills.length === 0 && (
          <Text color="color.text.subtle">No drills yet. Reports show here after a drill ends.</Text>
        )}
        {drills.map((drill) => (
          <Inline key={drill.id} spread="space-between" alignBlock="center" space="space.100" shouldWrap>
            <Text as="span">{`${drill.systemNames} drill · ${drill.whenText}`}</Text>
            <Button onClick={() => onOpen(drill.id)}>Open report</Button>
          </Inline>
        ))}
      </Stack>
    </Box>
  );
};

// ----- The report -----

// activationId is the drill's ID. onBack returns to the command board.
export const ReadinessReport = ({ activationId, onBack }) => {
  const [result, setResult] = useState(null); // { report } or { error } once loaded
  const [failed, setFailed] = useState(false); // true when it couldn't be loaded

  // "invoke" calls getReadinessReport in src/resolvers/report.js
  const load = useCallback(() => {
    setFailed(false); // shows the spinner while it loads
    return invoke('getReadinessReport', { activationId })
      .then(setResult)
      .catch((error) => {
        console.error("Couldn't load the readiness report:", error);
        setFailed(true);
      });
  }, [activationId]);

  useEffect(() => {
    load();
  }, [load]);

  if (failed) {
    return (
      <Page>
        <ReportHeader onBack={onBack} />
        <SectionMessage appearance="error">
          <Stack space="space.150" alignInline="start">
            <Text>Couldn't load the readiness report. Check your connection and try again.</Text>
            <Button onClick={load}>Try again</Button>
          </Stack>
        </SectionMessage>
      </Page>
    );
  }

  if (!result) {
    return (
      <Page>
        <ReportHeader onBack={onBack} />
        <Spinner size="large" label="Loading the readiness report" />
      </Page>
    );
  }

  // There is no report for this drill. The button is in the message, so the header doesn't repeat it.
  if (result.error) {
    return (
      <Page>
        <ReportHeader />
        <SectionMessage appearance={result.isInformation ? 'information' : 'error'}>
          <Stack space="space.150" alignInline="start">
            <Text>{result.error}</Text>
            <Button onClick={onBack}>Back to command board</Button>
          </Stack>
        </SectionMessage>
      </Page>
    );
  }

  const { report } = result;
  return (
    <Page>
      <ReportHeader summary={report.summary} onBack={onBack} />
      <Stack space="space.150">
        <Inline space="space.100" rowSpace="space.050" alignBlock="baseline" shouldWrap>
          <Heading as="h2" size="small">
            How the drill went
          </Heading>
          <Text as="span" color="color.text.subtle">
            {report.compareText}
          </Text>
        </Inline>
        <ReportTiles report={report} />
      </Stack>
      {/* null when the last drill has no improvement tasks to check */}
      {report.gaps && <GapsCard gaps={report.gaps} />}
      <Findings findings={report.findings} plan={report.plan} activationId={activationId} onPlanCreated={load} />
      {/* "stretch" keeps both cards the same height. On a phone Time to acknowledge comes first. */}
      <Inline space="space.200" alignBlock="stretch" shouldWrap>
        <Box xcss={reportCard}>
          <TimeToAcknowledge report={report} />
        </Box>
        <Box xcss={reportCard}>
          <Stack space="space.200">
            <Heading as="h2" size="small">
              Timeline
            </Heading>
            <EventList events={report.events} />
          </Stack>
        </Box>
      </Inline>
    </Page>
  );
};
