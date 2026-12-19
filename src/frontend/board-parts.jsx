// Pieces shared by the command board (index.jsx) and the readiness report (report.jsx):
// the page background, the DRILL and LIVE badges, the navy banner and its tiles,
// and the rows of the activity log. Moved here from index.jsx in task #37.

import React from 'react';
import { Box, Heading, Inline, Stack, Text, User, xcss } from '@forge/react';

// ----- Styles -----

// Less padding on a phone (below 480 px), so the cards get more room
const pageStyle = xcss({
  backgroundColor: 'elevation.surface.sunken',
  padding: 'space.150',
  '@media (min-width: 30rem)': { padding: 'space.300' },
});
const contentStyle = xcss({ width: '100%', maxWidth: '1280px' });
export const whiteCard = xcss({
  backgroundColor: 'elevation.surface',
  padding: 'space.200',
  borderRadius: 'radius.xlarge', // about 12 px
});

// DRILL and LIVE badges in the header
export const stateBadgeBase = { paddingInline: 'space.100', paddingBlock: 'space.025', borderRadius: 'radius.small' };
const drillBadge = xcss({ ...stateBadgeBase, backgroundColor: 'color.background.discovery.bold' });
const liveBadge = xcss({ ...stateBadgeBase, backgroundColor: 'color.background.neutral.bold' });

// Navy banner and its number tiles.
// Below 480 px (a phone) the banner and tiles have less padding and no minimum widths, so nothing
// sticks out of the banner. The "@media (min-width: 30rem)" parts apply from 480 px up, like the portal.
export const bannerStyle = xcss({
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
export const tilePair = xcss({
  flexGrow: 1,
  width: '100%',
  '@media (min-width: 30rem)': { width: '0', minWidth: '252px' }, // two 120 px tiles plus the space between
});
const overdueTile = xcss({ ...tileSize, backgroundColor: 'elevation.surface' });
const blueTile = xcss({ ...tileSize, backgroundColor: 'color.background.brand.bold.hovered' });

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

// ----- Page and badges -----

// Sunken page background, with the content at most 1280 px wide and centred
export const Page = ({ children }) => (
  <Box xcss={pageStyle}>
    <Stack alignInline="center">
      <Box xcss={contentStyle}>
        <Stack space="space.300">{children}</Stack>
      </Box>
    </Stack>
  </Box>
);

export const StateBadge = ({ isDrill }) => (
  <Box xcss={isDrill ? drillBadge : liveBadge}>
    <Text size="small" weight="bold" color="color.text.inverse">
      {isDrill ? 'DRILL' : 'LIVE'}
    </Text>
  </Box>
);

// ----- Banner -----

// Navy banner: a title, a line under it, and four tiles in two pairs
export const BannerFrame = ({ title, subtitle, tiles }) => (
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

// The white tile: a coloured label, a number, and an optional line under it in the same colour.
// note (optional) adds one more line that isn't coloured, e.g. "vs 2 last time" in the readiness report.
export const WhiteTile = ({ label, color, count, detail, note }) => (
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
      {note && (
        <Text as="span" size="small" color="color.text.subtle">
          {note}
        </Text>
      )}
    </Stack>
  </Box>
);

// A blue tile: a label, a value, and anything under it (a line of text or segments)
export const BlueTile = ({ label, value, space = 'space.050', children }) => (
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

// ----- Activity log rows -----

// One row per event: a dot joined to the next one by a line, the time and the text
export const EventList = ({ events }) => (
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
);
