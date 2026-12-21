// Setup tab: loads the sample hospital, or deletes everything Fallback has saved (task #24).

import React, { useState } from 'react';
import {
  Button,
  ErrorMessage,
  Inline,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
  ModalTitle,
  ModalTransition,
  SectionMessage,
  Stack,
  Text,
} from '@forge/react';
import { invoke } from '@forge/bridge';
import { ListCard } from './parts';

// onSaved updates the counts in the page's banner
export const DemoScreen = ({ onSaved }) => {
  const [working, setWorking] = useState(false); // true while loading or resetting
  const [isConfirmOpen, setIsConfirmOpen] = useState(false); // the "Are you sure?" box
  const [message, setMessage] = useState(null);
  const [error, setError] = useState(null);

  // Runs one backend action (src/resolvers/setup.js) and shows how it went.
  // describe turns a successful result into the message on screen.
  // failedText is shown when the action couldn't be run, e.g. the connection dropped.
  const run = async (action, describe, failedText) => {
    setWorking(true);
    setMessage(null);
    setError(null);
    try {
      const result = await invoke(action);
      if (result.error) setError(result.error); // e.g. something is already saved
      else {
        setMessage(describe(result));
        onSaved();
      }
    } catch (err) {
      console.error(`${action} didn't work:`, err);
      setError(failedText);
    }
    setWorking(false);
  };

  const load = () =>
    run(
      'loadDemoHospital',
      ({ saved }) =>
        `Sample hospital loaded: ${saved.systems} systems, ${saved.departments} departments ` +
        `and ${saved.procedures} procedures, plus the phone tree and settings.`,
      "Couldn't load the demo hospital. Check your connection and try again."
    );

  const reset = () => {
    setIsConfirmOpen(false);
    return run(
      'resetAllData',
      ({ deleted }) => `Reset done. Records deleted: ${deleted}.`,
      "Couldn't finish the reset. Check your connection and try again."
    );
  };

  return (
    // Everything in one white card. The "Are you sure?" box still opens on top of the page.
    <ListCard>
      <Stack space="space.200">
        <SectionMessage title="SAMPLE, NOT CLINICAL GUIDANCE">
          <Text>
            This loads a made-up hospital for trying out Fallback. You become the coordinator and
            backup for its departments, shown under sample names.
          </Text>
        </SectionMessage>

        {/* shouldWrap puts Reset on a second line when there isn't room, e.g. on a phone */}
        <Inline space="space.100" shouldWrap>
          <Button appearance="primary" onClick={load} isDisabled={working}>
            Load demo hospital
          </Button>
          <Button onClick={() => setIsConfirmOpen(true)} isDisabled={working}>
            Reset
          </Button>
        </Inline>

        {working && <Text>Working...</Text>}
        {message && (
          <SectionMessage appearance="success">
            <Text>{message}</Text>
          </SectionMessage>
        )}
        {error && <ErrorMessage>{error}</ErrorMessage>}

        <ModalTransition>
          {isConfirmOpen && (
            <Modal onClose={() => setIsConfirmOpen(false)}>
              <ModalHeader>
                <ModalTitle>Delete everything in Fallback?</ModalTitle>
              </ModalHeader>
              <ModalBody>
                <Text>
                  This deletes everything Fallback has saved on this site, including setup typed in by
                  hand and any downtime in progress. It can't be undone.
                </Text>
              </ModalBody>
              <ModalFooter>
                <Button appearance="subtle" onClick={() => setIsConfirmOpen(false)}>
                  Cancel
                </Button>
                <Button appearance="danger" onClick={reset}>
                  Delete everything
                </Button>
              </ModalFooter>
            </Modal>
          )}
        </ModalTransition>
      </Stack>
    </ListCard>
  );
};
