import assert from 'node:assert/strict';
import { afterEach, beforeEach, test } from 'node:test';
import { downloadFromDrive, pickFromDrive } from '../src/libs/driveImport.ts';
import { getGooglePickerConfig } from '../src/libs/googlePickerConfig.ts';
import { checkEnvironmentReadiness } from '../src/libs/environmentReadiness.ts';

const CLIENT_ID = '123456-abc_d.apps.googleusercontent.com';
const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const SHEET = 'application/vnd.google-apps.spreadsheet';
const originalFetch = globalThis.fetch;
let seen;

function fakeGoogle({ token = { access_token: 'token-1', expires_in: 3600, scope: SCOPE }, tokenError, response } = {}) {
  seen = { signIns: 0, builder: {}, visible: [] };
  class DocsView { setIncludeFolders() { return this; } setMimeTypes() { return this; } setMode() { return this; } setEnableDrives() { return this; } }
  class PickerBuilder {
    constructor() {
      for (const name of ['addView', 'enableFeature', 'setSelectableMimeTypes', 'setMaxItems', 'setLocale', 'setTitle', 'setAppId', 'setDeveloperKey', 'setOAuthToken', 'setCallback']) {
        this[name] = (value) => { seen.builder[name] = value; return this; };
      }
    }
    build() {
      return { setVisible: (visible) => { seen.visible.push(visible); if (visible && response) queueMicrotask(() => { seen.builder.setCallback({ action: 'loaded' }); seen.builder.setCallback(response); }); } };
    }
  }
  globalThis.window = {
    gapi: { load: (_name, { callback }) => callback() },
    google: {
      accounts: { oauth2: { initTokenClient: (options) => { seen.token = options; return { requestAccessToken: () => { seen.signIns++; if (tokenError) options.error_callback(tokenError); else options.callback(token); } }; } } },
      picker: { PickerBuilder, DocsView, ViewId: { DOCS: 'all' }, DocsViewMode: { LIST: 'list' }, Feature: { MULTISELECT_ENABLED: 'multi' }, Action: { PICKED: 'picked', CANCEL: 'cancel', ERROR: 'error' } },
    },
  };
}

function fakeDrive(files) {
  const calls = [];
  globalThis.fetch = async (url, { headers }) => {
    calls.push(String(url));
    assert.match(headers.Authorization, /^Bearer /);
    const { pathname, searchParams } = new URL(url);
    const file = files[decodeURIComponent(pathname.split('/')[4])];
    if (typeof file === 'function') return file();
    if (!file) return Response.json({ error: { errors: [{ reason: 'notFound' }] } }, { status: 404 });
    if (searchParams.has('fields')) return Response.json(file.info);
    return new Response(file.body ?? 'x');
  };
  return calls;
}

const config = { clientId: CLIENT_ID, apiKey: 'key', appId: '123456' };
const signal = () => new AbortController().signal;
const photo = (name, more) => ({ info: { name, mimeType: 'image/jpeg', size: '1', modifiedTime: '2026-12-01T10:00:00.000Z', ...more } });

/** An expired token (401) is the only thing that clears the one kept in memory. */
async function signOut() {
  fakeDrive({ gone: () => Response.json({}, { status: 401 }) });
  await downloadFromDrive([{ id: 'gone', name: 'x' }], signal(), () => {});
}

beforeEach(signOut);
afterEach(() => { globalThis.fetch = originalFetch; delete globalThis.window; });

test('reads the project number from the client ID and hides the button when incomplete', () => {
  assert.deepEqual(getGooglePickerConfig({ GOOGLE_PICKER_CLIENT_ID: ` ${CLIENT_ID} `, GOOGLE_PICKER_API_KEY: 'key' }), config);
  assert.equal(getGooglePickerConfig({}), null);
  assert.equal(getGooglePickerConfig({ GOOGLE_PICKER_CLIENT_ID: CLIENT_ID }), null);
  assert.equal(getGooglePickerConfig({ GOOGLE_PICKER_CLIENT_ID: 'wrong', GOOGLE_PICKER_API_KEY: 'key' }), null);
  const withSecret = { GOOGLE_PICKER_CLIENT_ID: CLIENT_ID, GOOGLE_PICKER_API_KEY: 'GOCSPX-example' };
  assert.equal(getGooglePickerConfig(withSecret), null);
  const flagged = (env) => checkEnvironmentReadiness(env).some(({ key }) => key === 'Google Drive');
  assert.equal(flagged({}), false);
  assert.equal(flagged({ GOOGLE_PICKER_API_KEY: 'key' }), true);
  assert.equal(flagged(withSecret), true);
  assert.equal(flagged({ GOOGLE_PICKER_CLIENT_ID: CLIENT_ID, GOOGLE_PICKER_API_KEY: 'key' }), false);
});

test('asks only for the chosen files and signs in once per hour', async () => {
  fakeGoogle({ response: { action: 'picked', docs: [{ id: 'a', name: 'a.jpg', url: 'https://drive' }] } });
  assert.deepEqual(await pickFromDrive(config, 201, signal()), [{ id: 'a', name: 'a.jpg' }]);
  await pickFromDrive(config, 201, signal());
  assert.equal(seen.signIns, 1);
  assert.equal(seen.token.scope, SCOPE);
  assert.equal(seen.token.include_granted_scopes, false);
  assert.equal(seen.builder.setAppId, '123456');
  assert.equal(seen.builder.setOAuthToken, 'token-1');
  assert.deepEqual(seen.visible, [true, false, true, false]);
});

test('closing any Google window is not an error, a blocked one is', async () => {
  fakeGoogle({ tokenError: { type: 'popup_closed' } });
  assert.equal(await pickFromDrive(config, 1, signal()), null);
  fakeGoogle({ token: { error: 'access_denied' } });
  assert.equal(await pickFromDrive(config, 1, signal()), null);
  fakeGoogle({ tokenError: { type: 'popup_failed_to_open' } });
  await assert.rejects(pickFromDrive(config, 1, signal()), /pop-ups/);
  fakeGoogle({ token: { access_token: 't', expires_in: 3600, scope: 'openid' } });
  await assert.rejects(pickFromDrive(config, 1, signal()), /permita/);
  fakeGoogle({ response: { action: 'cancel' } });
  assert.equal(await pickFromDrive(config, 1, signal()), null);
  fakeGoogle({ response: { action: 'error' } });
  await assert.rejects(pickFromDrive(config, 1, signal()), /não respondeu/);
});

test('starting over closes the window that was open', async () => {
  fakeGoogle();
  const attempt = new AbortController();
  const pending = pickFromDrive(config, 1, attempt.signal);
  await new Promise((resolve) => setTimeout(resolve, 5));
  attempt.abort();
  assert.equal(await pending, null);
  assert.deepEqual(seen.visible, [true, false]);
});

test('downloads in the chosen order and turns Google Sheets into .xlsx', async () => {
  const calls = fakeDrive({
    slow: photo('foto_1.jpg'),
    sheet: { info: { name: 'Posts de janeiro', mimeType: SHEET, modifiedTime: '2026-12-01T10:00:00.000Z' }, body: 'PK' },
    csv: { info: { name: 'legendas', mimeType: 'text/csv', size: '3' } },
  });
  const progress = [];
  const { files, messages } = await downloadFromDrive([{ id: 'slow', name: '' }, { id: 'sheet', name: '' }, { id: 'csv', name: '' }], signal(), (done) => progress.push(done));
  assert.deepEqual(files.map(({ name }) => name), ['foto_1.jpg', 'Posts de janeiro.xlsx', 'legendas.csv']);
  assert.equal(files[0].type, 'image/jpeg');
  assert.equal(files[0].lastModified, Date.parse('2026-12-01T10:00:00.000Z'));
  assert.deepEqual(messages, []);
  assert.deepEqual(progress, [1, 2, 3]);
  assert.ok(calls.some((url) => url.includes('/sheet/export?mimeType=')));
});

test('reports what failed and keeps the rest', async () => {
  const calls = fakeDrive({
    ok: photo('ok.jpg'),
    big: photo('big.mp4', { size: String(96 * 1024 * 1024) }),
    locked: photo('locked.jpg', { capabilities: { canDownload: false } }),
    offline: () => { throw new TypeError('Failed to fetch'); },
  });
  const { files, messages } = await downloadFromDrive(['big', 'locked', 'gone', 'offline', 'ok'].map((id) => ({ id, name: `${id}.jpg` })), signal(), () => {});
  assert.deepEqual(files.map(({ name }) => name), ['ok.jpg']);
  assert.equal(messages.length, 3);
  assert.match(messages.join(' '), /"big\.jpg": mais de 95 MB\./);
  assert.match(messages.join(' '), /"locked\.jpg", "gone\.jpg": sem permissão/);
  assert.match(messages.join(' '), /"offline\.jpg": a conexão caiu/);
  assert.ok(!calls.some((url) => url.includes('/big?alt=media')));
});

test('retries when Google is busy and stops everything when no file can work', async () => {
  let tries = 0;
  fakeDrive({ busy: () => ++tries === 1 ? new Response('', { status: 503 }) : tries === 2 ? Response.json({ name: 'b.jpg', mimeType: 'image/jpeg' }) : new Response('x') });
  assert.equal((await downloadFromDrive([{ id: 'busy', name: 'b' }], signal(), () => {})).files.length, 1);

  const off = () => Response.json({ error: { errors: [{ reason: 'accessNotConfigured' }] } }, { status: 403 });
  const calls = fakeDrive(Object.fromEntries(Array.from({ length: 10 }, (_, index) => [`f${index}`, off])));
  const { messages } = await downloadFromDrive(Array.from({ length: 10 }, (_, index) => ({ id: `f${index}`, name: 'x' })), signal(), () => {});
  assert.deepEqual(messages, ['A Google Drive API não está ativada no projeto do Arcsync no Google Cloud.']);
  assert.equal(calls.length, 3);
});

test('stopping keeps the files that already arrived', async () => {
  const attempt = new AbortController();
  fakeDrive(Object.fromEntries(Array.from({ length: 9 }, (_, index) => [`f${index}`, photo(`f${index}.jpg`)])));
  const { files, messages } = await downloadFromDrive(Array.from({ length: 9 }, (_, index) => ({ id: `f${index}`, name: 'x' })), attempt.signal, () => attempt.abort());
  assert.ok(files.length >= 1 && files.length < 9);
  assert.match(messages[0], /Download interrompido: \d de 9/);
});
