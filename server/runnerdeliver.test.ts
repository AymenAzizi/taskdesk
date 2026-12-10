// Follow-up messages sent while a non-Claude turn (whose inbox is closed for the whole turn) is running must queue
// in `run.inbox.late` and execute sequentially after the active turn finishes, never launching a concurrent `runTurn()`.
import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'td-deliver-'));
const data = path.join(dir, 'data');
const work = path.join(dir, 'work');
fs.mkdirSync(data, { recursive: true });
fs.mkdirSync(work, { recursive: true });
process.env.TASKDESK_DATA = data;
process.env.HOME = dir;
process.env.TASKDESK_CRASH_RETRIES = '0';
process.env.TASKDESK_ACCOUNT_USAGE = 'off';

let inFlight = 0;
let maxInFlight = 0;
const requests: Array<{ messages: Array<{ role: string; content: unknown }> }> = [];
let onFirstStart!: () => void;
const firstStarted = new Promise<void>((r) => { onFirstStart = r; });
let releaseFirst!: () => void;
const firstGate = new Promise<void>((r) => { releaseFirst = r; });

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', (d) => (body += d));
  req.on('end', async () => {
    if (!req.url?.includes('/chat/completions')) {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [] }));
      return;
    }
    const parsed = JSON.parse(body) as { messages: Array<{ role: string; content: unknown }>; stream?: boolean };
    // Real agent-loop turns stream with SSE; ignore non-streaming one-shot calls (e.g. task title/summary).
    if (!parsed.stream) {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ id: 'oneshot', model: 'fake/model', choices: [{ message: { content: 'Test title' }, finish_reason: 'stop' }] }));
      return;
    }
    const reqNum = requests.length + 1;
    requests.push(parsed);
    inFlight++;
    if (inFlight > maxInFlight) maxInFlight = inFlight;
    if (reqNum === 1) {
      onFirstStart();
      await firstGate;
    }
    const text = reqNum === 1 ? 'first reply' : 'second reply';
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const sendSse = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
    sendSse({ id: `gen-${reqNum}`, model: 'fake/model', choices: [{ delta: { content: text } }] });
    sendSse({ id: `gen-${reqNum}`, choices: [{ delta: {}, finish_reason: 'stop' }] });
    sendSse({ id: `gen-${reqNum}`, model: 'fake/model', choices: [], usage: { prompt_tokens: 50, completion_tokens: 5 } });
    res.end('data: [DONE]\n\n');
    inFlight--;
  });
});

await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
const port = (server.address() as { port: number }).port;

fs.writeFileSync(
  path.join(data, 'providers.json'),
  JSON.stringify([
    {
      id: 'loop-test',
      kind: 'anthropic',
      name: 'Loop Test',
      baseUrl: `http://127.0.0.1:${port}/api`,
      keyless: true,
      loop: true,
      models: ['fake/model'],
    },
  ]),
);

const store = await import('./store.ts');
const { send } = await import('./runner.ts');

after(async () => {
  await new Promise<void>((r) => server.close(() => r()));
});
process.on('exit', () => fs.rmSync(dir, { recursive: true, force: true }));

test('follow-up message during a closed-inbox turn queues and runs sequentially instead of starting a concurrent turn', async () => {
  const task = store.createTask({ prompt: 'p', cwd: work, model: 'fake/model', provider: 'loop-test' });

  const firstTurn = send(task.id, 'first message', 'wait', 'person');
  await firstStarted;

  const secondSend = send(task.id, 'second message', 'wait', 'person');
  // Give deliver() time to await uploadsForSession() and either queue or erroneously start a concurrent turn.
  await new Promise((r) => setTimeout(r, 80));

  try {
    assert.equal(requests.length, 1, 'must not start a second concurrent turn while the first turn is still running');
    assert.equal(maxInFlight, 1, 'at most one turn may be in flight for the same task');
    const secondEv = store.getEvents(task.id).find((e) => e.kind === 'user' && e.text === 'second message');
    assert.ok(secondEv?.kind === 'user' && secondEv.queued === true, 'follow-up message should be marked queued while turn 1 runs');
  } finally {
    releaseFirst();
    await Promise.all([firstTurn, secondSend]);
  }

  assert.equal(maxInFlight, 1, 'turns must execute sequentially without overlap');
  assert.equal(requests.length, 2, 'queued follow-up message must run as the second turn after turn 1 settles');
  const secondReqUserText = JSON.stringify(requests[1].messages);
  assert.ok(secondReqUserText.includes('second message'), 'second turn must carry the queued follow-up message');
  const replies = store.getEvents(task.id).filter((e) => e.kind === 'assistant').map((e) => e.text);
  assert.deepEqual(replies, ['first reply', 'second reply']);
});
