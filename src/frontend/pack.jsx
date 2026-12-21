// The printable offline pack (task #33): the phone tree and every approved procedure on one plain page,
// so a hospital can print it before a downtime and use it when nothing digital works.
// UI Kit can't start printing by itself, so people print with the browser (Ctrl+P).
// The data comes from getPrintablePack in src/resolvers/index.js, ready to show.
// It loads once when it opens, with no automatic refresh.

import React, { useCallback, useEffect, useState } from 'react';
import {
  Box,
  Button,
  DynamicTable,
  Heading,
  Inline,
  List,
  ListItem,
  SectionMessage,
  Spinner,
  Stack,
  Text,
  xcss,
} from '@forge/react';
import { invoke } from '@forge/bridge';

// ----- Styles -----

// A white page, because it is meant for paper. Less padding on a phone (below 480 px).
const pageStyle = xcss({
  backgroundColor: 'elevation.surface',
  padding: 'space.150',
  '@media (min-width: 30rem)': { padding: 'space.300' },
});
const contentStyle = xcss({ width: '100%', maxWidth: '1280px' });

// One department: a white box with a thin grey edge. No coloured background, because browsers
// usually leave background colours out when printing.
const departmentBox = xcss({
  backgroundColor: 'elevation.surface',
  borderStyle: 'solid',
  borderWidth: 'border.width',
  borderColor: 'color.border',
  borderRadius: 'radius.large',
  padding: 'space.200',
});

// ----- Small pieces -----

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
// "2026-09-15" becomes "15 Sep 2026", like on the command board. Anything else is shown as saved.
const formatDate = (isoDate) => {
  const [year, month, day] = String(isoDate).split('-');
  const monthName = MONTHS[Number(month) - 1];
  return monthName && day ? `${Number(day)} ${monthName} ${year}` : isoDate;
};

// ----- Page and header -----

// White page, with the content at most 1280 px wide and centred
const PackPage = ({ children }) => (
  <Box xcss={pageStyle}>
    <Stack alignInline="center">
      <Box xcss={contentStyle}>
        <Stack space="space.300">{children}</Stack>
      </Box>
    </Stack>
  </Box>
);

const PackHeader = ({ onBack }) => (
  <Inline spread="space-between" alignBlock="start" space="space.150" shouldWrap>
    <Heading as="h1">Printable offline pack</Heading>
    <Button appearance="subtle" onClick={onBack}>
      Back to command board
    </Button>
  </Inline>
);

// ----- Phone tree -----

const PHONE_TREE_HEAD = {
  cells: [
    { key: 'order', content: '#' },
    { key: 'name', content: 'Name' },
    { key: 'role', content: 'Role' },
    { key: 'extension', content: 'Work extension' },
  ],
};

// The call list in calling order. No rowsPerPage, so every row shows (and prints) on one page.
const PhoneTree = ({ phoneTree }) => {
  const rows = phoneTree.map((person) => ({
    key: String(person.order),
    cells: [
      { key: 'order', content: String(person.order) },
      { key: 'name', content: person.name },
      { key: 'role', content: person.role || '—' },
      { key: 'extension', content: person.extension },
    ],
  }));
  return (
    <Stack space="space.150">
      <Heading as="h2" size="medium">
        Phone tree
      </Heading>
      <DynamicTable
        label="Phone tree"
        head={PHONE_TREE_HEAD}
        rows={rows}
        emptyView={<Text>No phone tree yet. A Jira admin adds it in Fallback setup → Phone tree.</Text>}
      />
    </Stack>
  );
};

// ----- Procedures -----

// "For Lab orders · v3 · approved 15 Sep 2026 by Downtime Planning Committee", like the portal.
// Any empty part is left out. The version is shown as saved, because it already includes the "v".
const detailsLine = (procedure) => {
  const approved = [procedure.approvedOn && formatDate(procedure.approvedOn), procedure.approvedBy && `by ${procedure.approvedBy}`]
    .filter(Boolean)
    .join(' ');
  return [procedure.systemName && `For ${procedure.systemName}`, procedure.version, approved && `approved ${approved}`]
    .filter(Boolean)
    .join(' · ');
};

// One procedure: its title, the grey details line, the label (such as "SAMPLE, NOT CLINICAL GUIDANCE")
// in bold text, then the steps in order. Bold text, not a Lozenge, so the label still shows on paper.
const Procedure = ({ procedure }) => {
  const details = detailsLine(procedure);
  return (
    <Stack space="space.100">
      <Heading as="h4" size="small">
        {procedure.title}
      </Heading>
      {details && <Text color="color.text.subtle">{details}</Text>}
      {procedure.label && <Text weight="bold">{procedure.label}</Text>}
      <List type="ordered">
        {(procedure.steps ?? []).map((step, index) => (
          <ListItem key={index}>{step}</ListItem>
        ))}
      </List>
    </Stack>
  );
};

// Every saved procedure, one box per department, in the order the backend sends them (A to Z)
const Procedures = ({ departments }) => (
  <Stack space="space.150">
    <Heading as="h2" size="medium">
      Procedures
    </Heading>
    {departments.length === 0 && (
      <Text>No approved procedures yet. A Jira admin adds them in Fallback setup → Procedures.</Text>
    )}
    {departments.map((department) => (
      <Box key={department.id} xcss={departmentBox}>
        <Stack space="space.200">
          <Heading as="h3" size="medium">
            {department.name}
          </Heading>
          {department.procedures.map((procedure) => (
            <Procedure key={procedure.systemId} procedure={procedure} />
          ))}
        </Stack>
      </Box>
    ))}
  </Stack>
);

// ----- The pack -----

// onBack returns to the command board
export const PrintablePack = ({ onBack }) => {
  const [pack, setPack] = useState(null); // the loaded pack, or null while loading
  const [failed, setFailed] = useState(false); // true when it couldn't be loaded

  // "invoke" calls getPrintablePack in src/resolvers/index.js
  const load = useCallback(() => {
    setFailed(false); // shows the spinner while it loads
    return invoke('getPrintablePack')
      .then(setPack)
      .catch((error) => {
        console.error("Couldn't load the printable pack:", error);
        setFailed(true);
      });
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  if (failed) {
    return (
      <PackPage>
        <PackHeader onBack={onBack} />
        <SectionMessage appearance="error">
          <Stack space="space.150" alignInline="start">
            <Text>Couldn't load the printable pack. Check your connection and try again.</Text>
            <Button onClick={load}>Try again</Button>
          </Stack>
        </SectionMessage>
      </PackPage>
    );
  }

  if (!pack) {
    return (
      <PackPage>
        <PackHeader onBack={onBack} />
        <Spinner size="large" label="Loading the printable pack" />
      </PackPage>
    );
  }

  return (
    <PackPage>
      <Stack space="space.100">
        <PackHeader onBack={onBack} />
        <Text color="color.text.subtle">{`Prepared ${pack.preparedText}`}</Text>
        <Text>
          To print (Chrome or Edge): select from the title down to the last step, press Ctrl+P (Cmd+P on Mac), open
          More settings and tick Selection only. Printing without a selection shows only the first screen.
        </Text>
      </Stack>
      <PhoneTree phoneTree={pack.phoneTree} />
      <Procedures departments={pack.departments} />
    </PackPage>
  );
};
