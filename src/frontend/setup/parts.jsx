// Shared look for the setup page (setup facelift): the navy banner with its number tiles,
// and the cards each tab puts its list and its form in.
// The banner's colours and tiles come from the command board (../board-parts.jsx).

import React from 'react';
import { Box, Heading, Inline, Stack, xcss } from '@forge/react';
import { BlueTile, WhiteTile, bannerStyle } from '../board-parts';

// ----- Styles -----

// The row of three tiles. On a phone (below 480 px) it takes the banner's full width,
// under the headline. From 480 px up each tile keeps at least 120 px, like the command board's.
const tileRowStyle = xcss({
  width: '100%',
  '@media (min-width: 30rem)': { width: '0', minWidth: '384px' }, // three 120 px tiles plus the two spaces between
});

// Less padding on a phone (below 480 px), so the cards get more room
const listCardStyle = xcss({
  backgroundColor: 'elevation.surface',
  borderStyle: 'solid',
  borderWidth: 'border.width', // 1 px
  borderColor: 'color.border',
  borderRadius: 'radius.xlarge', // about 12 px
  padding: 'space.200',
  '@media (min-width: 30rem)': { padding: 'space.300' },
});
const formCardStyle = xcss({
  backgroundColor: 'color.background.accent.blue.subtlest',
  borderRadius: 'radius.xlarge', // about 12 px
  padding: 'space.200',
  '@media (min-width: 30rem)': { padding: 'space.300' },
});

// Side by side, the list gets 3 parts of the row and the form 2 parts (60/40).
// On a phone (below 480 px) each takes the full width, so they stack: list first, then form.
// If the screen is too narrow for both minimum widths, the form drops under the list.
const listColumn = xcss({
  flexGrow: 3,
  width: '100%',
  '@media (min-width: 30rem)': { width: '0', minWidth: '300px' },
});
const formColumn = xcss({
  flexGrow: 2,
  width: '100%',
  '@media (min-width: 30rem)': { width: '0', minWidth: '260px' },
});

// ----- Banner -----

// A count, or "–" while it loads or when it couldn't be read
const showCount = (count) => (count === null || count === undefined ? '–' : String(count));

// Navy banner: the headline on the left and three number tiles on the right.
// counts is { systems, departments, procedures }, or null when they aren't known.
export const SetupBanner = ({ counts }) => (
  <Box xcss={bannerStyle}>
    <Inline space="space.200" alignBlock="center" spread="space-between" shouldWrap>
      <Heading as="h2" size="medium" color="color.text.inverse">
        Set this up once, before the first drill.
      </Heading>
      <Box xcss={tileRowStyle}>
        {/* "stretch" makes the tiles the same height */}
        <Inline space="space.150" alignBlock="stretch">
          <WhiteTile label="Systems" color="color.text.accent.blue.bolder" count={showCount(counts?.systems)} />
          <BlueTile label="Departments" value={showCount(counts?.departments)} />
          <BlueTile label="Procedures" value={showCount(counts?.procedures)} />
        </Inline>
      </Box>
    </Inline>
  </Box>
);

// ----- Cards -----

// White card with a thin border, for a tab's list or table
export const ListCard = ({ children }) => <Box xcss={listCardStyle}>{children}</Box>;

// Pale blue card, for a tab's form
export const FormCard = ({ children }) => <Box xcss={formCardStyle}>{children}</Box>;

// The list and the form side by side on a wide screen, stacked on a phone
export const TwoCards = ({ list, form }) => (
  <Inline space="space.200" alignBlock="start" shouldWrap>
    <Box xcss={listColumn}>
      <ListCard>{list}</ListCard>
    </Box>
    <Box xcss={formColumn}>
      <FormCard>{form}</FormCard>
    </Box>
  </Inline>
);

// The list at full width on top and the form under it, for tabs with wide tables
export const StackedCards = ({ list, form }) => (
  <Stack space="space.200">
    <ListCard>{list}</ListCard>
    <FormCard>{form}</FormCard>
  </Stack>
);
