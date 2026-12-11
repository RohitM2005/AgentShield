/* eslint-disable react-refresh/only-export-components -- Standalone browser fixture, without HMR. */
import { useState } from 'react';
import { flushSync } from 'react-dom';
import { createRoot } from 'react-dom/client';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth } from '../src/auth/AuthContext';
import { ProtectedRoute } from '../src/auth/ProtectedRoute';
import { Modal } from '../src/components/ui/Modal';
import { ToastProvider } from '../src/components/ui/Toast';
import { AgentsPage } from '../src/pages/console/AgentsPage';
import { ApprovalsPage } from '../src/pages/console/ApprovalsPage';

const root = createRoot(document.getElementById('root')!);
const result = document.getElementById('results')!;
let checks = 0;
function check(value: unknown, label: string) {
  if (!value) throw new Error(label);
  checks++;
}
const commit = (action: () => void) => flushSync(action);
const key = (name: string, shiftKey = false) => document.activeElement?.dispatchEvent(
  new KeyboardEvent('keydown', { key: name, shiftKey, bubbles: true, cancelable: true }),
);
const tick = () => new Promise(resolve => setTimeout(resolve, 10));
async function until(condition: () => boolean, label: string) {
  for (let attempt = 0; attempt < 30 && !condition(); attempt++) await tick();
  check(condition(), label);
}
const byId = (id: string) => document.getElementById(id)!;
const button = (label: string, within: ParentNode = document) =>
  Array.from(within.querySelectorAll('button')).find(element => element.textContent?.trim() === label);
const dialog = () => [...document.querySelectorAll('[role="dialog"]')].at(-1);
const click = (element?: HTMLElement | null) => {
  if (!element) throw Error('Missing fixture control');
  element.focus();
  commit(() => element.click());
};

function FocusFixture() {
  const [parent, setParent] = useState(false);
  const [child, setChild] = useState(false);
  return <main>
    <button id="trigger" onClick={() => setParent(true)}>Open parent</button>
    <Modal open={parent} onClose={() => setParent(false)} title="Parent" description="Parent description">
      <button id="nested" onClick={() => setChild(true)}>Open nested</button>
      <div style={{ height: 1800 }} />
    </Modal>
    <Modal open={child} onClose={() => setChild(false)} title="Child"
      footer={<button id="last">Last control</button>}>
      <input id="initial" data-dialog-initial aria-label="Fixture input" />
    </Modal>
  </main>;
}

function focusChecks() {
  commit(() => root.render(<FocusFixture />));
  const trigger = byId('trigger');
  click(trigger);
  const parent = dialog()!;
  check(parent.contains(document.activeElement), 'parent initial focus');
  check(byId('root').inert, 'background inert');
  trigger.focus();
  check(parent.contains(document.activeElement), 'background focus blocked');
  const panel = parent.querySelector('[data-dialog-panel]')!;
  check(panel.getBoundingClientRect().width <= document.documentElement.clientWidth, 'narrow dialog width');
  const scroll = parent.querySelector('.overflow-y-auto')!;
  check(scroll.scrollHeight > scroll.clientHeight, 'dialog content scrolls');
  click(byId('nested'));
  check(document.activeElement === byId('initial'), 'child initial focus');
  check((parent as HTMLElement).inert, 'parent inert with nested dialog');
  byId('last').focus();
  commit(() => key('Tab'));
  check(document.activeElement === dialog()!.querySelector('button'), 'Tab wraps');
  commit(() => key('Tab', true));
  check(document.activeElement === byId('last'), 'Shift+Tab wraps');
  commit(() => key('Escape'));
  check(dialog() === parent && document.activeElement === byId('nested'), 'Escape closes only top and restores nested trigger');
  commit(() => key('Escape'));
  check(!dialog() && document.activeElement === trigger && !byId('root').inert, 'restore trigger and background');
  click(trigger);
  trigger.remove();
  commit(() => key('Escape'));
  check(document.activeElement?.tagName === 'MAIN' && !byId('root').inert,
    'missing trigger fallback (' + document.activeElement?.tagName + ')');
  // Unmount on a clean React path after replacing the independent fixture.
}

const id = '22222222-2222-4222-8222-222222222222';
const requestId = '33333333-3333-4333-8333-333333333333';
const agentRecord = { id, name: 'Synthetic fixture', agentCode: 'FIXTURE', status: 'ACTIVE' };
const credential = 'synthetic-one-time-fixture';
const pending = { id: requestId, agentId: id, action: 'SEND_BULK_EMAIL', resource: 'bulk-mailer', params: {},
  reason: 'Synthetic', decision: 'HUMAN_APPROVAL', status: 'PENDING', riskScore: 75, riskFactors: [],
  explanation: 'Review required', createdAt: '2026-12-10T12:00:00Z', expiresAt: '2099-12-10T12:15:00Z' };
const waiting: { kind: string; release: (response: Response) => void }[] = [];
const json = (body: unknown, status = 200, headers = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
const registration = (header = true) =>
  json({ ...agentRecord, apiKey: credential }, 201, header ? { 'Cache-Control': 'no-store' } : {});
let issue = 0;
Object.assign(window, { fixtureFetch: async (input: Request) => {
  const path = new URL(input.url).pathname;
  if (path === '/api/auth/login') return json({ token: `test.header.session${++issue}`,
    expiresAt: new Date(Date.now() + 60000).toISOString(), user: { id, email: 'fixture@example.test', role: 'ADMIN' } });
  if (path === '/api/agents' && input.method === 'GET') return json({ items: [], total: 0 });
  if (path === '/api/requests/pending') return json({ items: [pending], total: 1 });
  if (path === '/api/agents' || path === `/api/approvals/${requestId}/decision`) {
    return new Promise<Response>(resolve => waiting.push({ kind: input.method + ' ' + path, release: resolve }));
  }
  throw Error('Unexpected browser fixture endpoint');
} });

let navigate: (path: string) => void;
let signIn: () => Promise<void>;
let signOut: () => void;
function Controls() {
  navigate = useNavigate();
  const auth = useAuth();
  signIn = () => auth.login('fixture@example.test', 'synthetic-password');
  signOut = auth.logout;
  return <span id="signed-in">{String(auth.isAuthenticated)}</span>;
}

function change(element: HTMLInputElement | HTMLTextAreaElement, text: string) {
  const proto = element instanceof HTMLInputElement ? HTMLInputElement.prototype : HTMLTextAreaElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')!.set!.call(element, text);
  commit(() => element.dispatchEvent(new Event('input', { bubbles: true })));
}

async function registrationSubmit() {
  await until(() => Boolean(button('Register Agent')), 'agent page loaded');
  click(button('Register Agent'));
  change(byId('new-agent-name') as HTMLInputElement, 'Synthetic name');
  click(button('Register Agent', dialog()));
  await until(() => waiting[0]?.kind === 'POST /api/agents', 'registration dispatched exactly once');
  return waiting.shift()!.release;
}

async function sessionChecks() {
  // A separate root keeps the focus fixture's intentionally removed trigger isolated.
  commit(() => root.unmount());
  const container = byId('root');
  const app = createRoot(container);
  commit(() => app.render(
    <MemoryRouter initialEntries={['/test-outside']}><AuthProvider><ToastProvider><Controls />
      <Routes>
        <Route path="/test-outside" element={<main>Fixture route</main>} />
        <Route path="/login" element={<main>Signed out</main>} />
        <Route path="/app/agents" element={<ProtectedRoute allowedRoles={['ADMIN']}><AgentsPage /></ProtectedRoute>} />
        <Route path="/app/approvals" element={<ProtectedRoute allowedRoles={['ADMIN']}><ApprovalsPage /></ProtectedRoute>} />
      </Routes>
    </ToastProvider></AuthProvider></MemoryRouter>,
  ));
  await signIn();
  commit(() => navigate('/app/agents'));

  let release = await registrationSubmit();
  release(registration(false));
  await until(() => Boolean(dialog()?.textContent?.includes('could not be verified')), 'invalid registration reconciles');
  check(!document.body.textContent?.includes(credential), 'invalid registration does not expose key');
  click(button('Cancel', dialog()));
  const refresh = button('Refresh');
  click(refresh);
  await until(() => refresh?.disabled === false, 'refresh finishes');

  release = await registrationSubmit();
  release(registration());
  await until(() => Boolean(dialog()?.textContent?.includes('X-API-KEY CREDENTIAL')), 'verified credential dialog opens');
  check(!dialog()?.textContent?.includes(credential), 'credential starts masked');
  commit(() => key('Escape'));
  check(Boolean(dialog()?.textContent?.includes('Confirm that you have transferred')), 'Escape respects acknowledgment');
  click(button('Reveal', dialog()));
  check(Boolean(dialog()?.textContent?.includes(credential)), 'explicit reveal');
  click(dialog()?.querySelector('input[type="checkbox"]'));
  commit(() => key('Escape'));
  check(!dialog() && !document.body.textContent?.includes(credential), 'acknowledged close clears rendered key');

  release = await registrationSubmit();
  commit(() => navigate('/test-outside'));
  release(registration());
  await tick();
  check(!dialog() && !document.body.textContent?.includes(credential), 'late registration after navigation stays closed');
  check(!container.inert, 'navigation restores interaction');
  commit(() => navigate('/app/agents'));
  release = await registrationSubmit();
  commit(signOut);
  release(registration());
  await tick();
  check(!dialog() && !document.body.textContent?.includes(credential), 'late registration after logout stays closed');

  await signIn();
  commit(() => navigate('/app/approvals'));
  await until(() => Boolean(button('Approve')), 'approval queue loaded');
  click(button('Approve'));
  change(byId('approval-comment') as HTMLTextAreaElement, 'Synthetic review');
  const form = byId('approval-decision-form');
  commit(() => form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })));
  await until(() => waiting[0]?.kind === `POST /api/approvals/${requestId}/decision`, 'approval dispatched');
  const finish = waiting.shift()!.release;
  commit(signOut);
  await signIn();
  commit(() => navigate('/test-outside'));
  finish(json({ ...pending, status: 'APPROVED' }));
  await tick();
  check(!document.body.textContent?.includes('Request approved (APPROVED)'), 'obsolete approval has no success toast');
  check(byId('signed-in').textContent === 'true', 'replacement session stays signed in');
  check(waiting.length === 0, 'no mutation replay');
  commit(() => app.unmount());
}

async function run() {
  focusChecks();
  await sessionChecks();
  result.textContent = `PASS ${checks} browser assertions`;
}

void run().catch(error => { result.textContent = 'FAIL ' + (error instanceof Error ? error.message : 'Unknown browser error'); });
