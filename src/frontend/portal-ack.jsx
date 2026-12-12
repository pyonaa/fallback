import React, { useState } from 'react';
import ForgeReconciler, { Button, Text } from '@forge/react';
import { invoke } from '@forge/bridge';

// Task 18 test: one Acknowledge button shown in the customer portal header
const App = () => {
  // The note under the button: empty at first, then "Saved" or an error
  const [message, setMessage] = useState('');

  // Ask the backend to save the press, then show what came back
  const acknowledge = async () => {
    try {
      const result = await invoke('acknowledgeTest');
      setMessage(`Saved: ${result.accountType} at ${result.pressedAt}`);
    } catch (error) {
      setMessage(`Could not save: ${error.message}`);
    }
  };

  return (
    <>
      <Text>Fallback test: press to acknowledge</Text>
      <Button onClick={acknowledge}>Acknowledge</Button>
      {message && <Text>{message}</Text>}
    </>
  );
};

ForgeReconciler.render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);