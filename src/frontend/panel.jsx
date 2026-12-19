// "MediMesh relay" issue panel (UI Kit, read-only).
// Shows the relay chain, approver and Team, a status timeline built from real comments and transitions,
// and why this match / why not. It renders NOTHING on issues that are not MediMesh needs or exchange tasks.
// It never changes anything: there are no write calls in this file.
import React, { useEffect, useState } from 'react';
import ForgeReconciler, { Box, Button, Heading, Inline, Lozenge, SectionMessage, Spinner, Stack, Strong, Text, useProductContext } from '@forge/react';
import { invoke } from '@forge/bridge';

const appearanceFor = (status) => (status === 'Done' ? 'success' : status === 'To Do' || !status ? 'default' : 'inprogress');
const when = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : d.toISOString().slice(0, 16).replace('T', ' '); };

const Panel = () => {
  const context = useProductContext();
  const issueKey = context?.extension?.issue?.key;
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!issueKey) return;
    setData(null);
    setError(null);
    invoke('issue-panel', { issueKey }).then(setData).catch((e) => setError(String(e?.message || e)));
  }, [issueKey, attempt]);

  if (error) return <SectionMessage appearance="warning" title="MediMesh could not load"><Text>{error}</Text><Button onClick={() => setAttempt(attempt + 1)}>Retry</Button></SectionMessage>;
  if (!issueKey || !data) return <Spinner label="Loading MediMesh relay" />;
  // Unrelated issue: show nothing (Forge cannot hide the panel frame itself, but the content is empty).
  if (!data.relevant) return null;
  if (data.message) return <Text>{data.message}</Text>;

  return (
    <Stack space="space.150">
      {data.sampleData && <Inline space="space.100"><Lozenge appearance="moved">SAMPLE DATA</Lozenge><Text>Fictional hospitals, no patient data.</Text></Inline>}
      <Stack space="space.050">
        <Heading size="small">{data.kind === 'exchange' ? 'Relay chain' : 'Recommended path'}</Heading>
        {data.chain.length > 0
          ? <Text><Strong>{data.chain.join('  →  ')}</Strong></Text>
          : <Text>{data.noMatch ? 'No eligible direct match or relay chain exists for this need right now.' : 'No chain information.'}</Text>}
        {data.steps.map((s) => (
          <Inline key={s.order} space="space.100" alignBlock="center">
            <Text>{s.order}. {s.item} x{s.quantity}: {s.from} to {s.to}</Text>
            {s.taskKey && <Lozenge appearance={appearanceFor(s.status)}>{`${s.taskKey}: ${s.status || 'unknown'}${s.current ? ' (this task)' : ''}`}</Lozenge>}
          </Inline>
        ))}
        {data.alternatives?.map((a, i) => <Text key={i}>Alternative: {a.chain.join(' → ')}. {a.why}</Text>)}
      </Stack>

      <Stack space="space.050">
        <Heading size="small">Approver</Heading>
        {data.graph === 'unavailable' && (
          <Inline space="space.100" alignBlock="center">
            <Lozenge appearance="removed">Teamwork Graph temporarily unavailable</Lozenge>
            <Button appearance="subtle" onClick={() => setAttempt(attempt + 1)}>Retry</Button>
          </Inline>
        )}
        {data.approver && <Text>Suggested: <Strong>{data.approver.name}</Strong>, Team {data.approver.team} (Teamwork Graph). A suggestion only; a human decides.</Text>}
        {!data.approver && data.graph !== 'unavailable' && <Text>No team mapped. Name an Atlassian Team after the hospital to see a suggested approver.</Text>}
        {data.assignee && <Text>Assignee: {data.assignee}</Text>}
      </Stack>

      <Stack space="space.050">
        <Heading size="small">Why this match</Heading>
        {data.why ? <Text>{data.why}</Text> : <Text>{data.whyNotMatch || 'No explanation available.'}</Text>}
        {data.whyNot.length > 0 && <Heading size="xsmall">Why not</Heading>}
        {data.whyNot.map((w, i) => <Text key={i}>{w}</Text>)}
      </Stack>

      {data.timeline.length > 0 && (
        <Stack space="space.050">
          <Heading size="small">Timeline</Heading>
          {data.timeline.map((e, i) => <Text key={i}>{when(e.at)}  {e.text}</Text>)}
        </Stack>
      )}
      <Box><Text>Read-only. MediMesh moves nothing; humans approve every transfer.</Text></Box>
    </Stack>
  );
};

ForgeReconciler.render(<React.StrictMode><Panel /></React.StrictMode>);
