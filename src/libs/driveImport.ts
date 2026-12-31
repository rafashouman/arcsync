import { MAX_POST_BYTES } from './batchImport';
import type { GooglePickerConfig } from './googlePickerConfig';

// Everything here runs in the browser: the Google token never reaches our server.

const SCOPE = 'https://www.googleapis.com/auth/drive.file';
const FILES_URL = 'https://www.googleapis.com/drive/v3/files';
const GOOGLE_SHEET = 'application/vnd.google-apps.spreadsheet';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const PICKABLE_TYPES = [
  'image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/quicktime', 'video/webm',
  // Windows often labels .csv files as Excel.
  GOOGLE_SHEET, XLSX, 'text/csv', 'application/vnd.ms-excel',
].join(',');
const PARALLEL_DOWNLOADS = 3;

export interface DriveDocument { id: string; name: string }

interface TokenResponse { access_token?: string; expires_in?: number | string; scope?: string; error?: string }
interface PickerResponse { action: string; docs?: DriveDocument[] }
interface Picker { setVisible(visible: boolean): void; dispose?(): void }
interface DocsView {
  setIncludeFolders(value: boolean): DocsView;
  setMimeTypes(types: string): DocsView;
  setMode(mode: unknown): DocsView;
  setEnableDrives(value: boolean): DocsView;
}
interface PickerBuilder {
  addView(view: DocsView): PickerBuilder;
  enableFeature(feature: unknown): PickerBuilder;
  setSelectableMimeTypes(types: string): PickerBuilder;
  setMaxItems(max: number): PickerBuilder;
  setLocale(locale: string): PickerBuilder;
  setTitle(title: string): PickerBuilder;
  setAppId(id: string): PickerBuilder;
  setDeveloperKey(key: string): PickerBuilder;
  setOAuthToken(token: string): PickerBuilder;
  setCallback(callback: (response: PickerResponse) => void): PickerBuilder;
  build(): Picker;
}
interface GoogleWindow {
  gapi?: { load(name: string, options: { callback: () => void; onerror: () => void }): void };
  google?: {
    accounts?: { oauth2: { initTokenClient(options: {
      client_id: string; scope: string; include_granted_scopes: boolean;
      callback: (response: TokenResponse) => void; error_callback: (error: { type?: string }) => void;
    }): { requestAccessToken(): void } } };
    picker?: {
      PickerBuilder: new () => PickerBuilder;
      DocsView: new (viewId: unknown) => DocsView;
      ViewId: { DOCS: unknown };
      DocsViewMode: { LIST: unknown };
      Feature: { MULTISELECT_ENABLED: unknown };
      Action: { PICKED: string; CANCEL: string; ERROR: string };
    };
  };
}

const googleWindow = () => window as unknown as GoogleWindow;
const LOAD_ERROR = 'Não foi possível abrir o Google Drive. Confira a internet e se algum bloqueador está impedindo o Google.';

let token: { value: string; expiresAt: number } | null = null;

function loadScript(src: string) {
  return new Promise<void>((resolve, reject) => {
    const script = document.createElement('script');
    script.src = src;
    script.async = true;
    script.onload = () => resolve();
    // A failed tag never loads again, so the next click needs a new one.
    script.onerror = () => { script.remove(); reject(new Error(LOAD_ERROR)); };
    document.head.append(script);
  });
}

async function loadGoogle() {
  const page = googleWindow();
  await Promise.all([
    page.google?.accounts?.oauth2 ? null : loadScript('https://accounts.google.com/gsi/client'),
    page.gapi ? null : loadScript('https://apis.google.com/js/api.js'),
  ]);
  if (!page.google?.picker) await new Promise<void>((resolve, reject) => {
    if (!page.gapi) return reject(new Error(LOAD_ERROR));
    page.gapi.load('picker', { callback: resolve, onerror: () => reject(new Error(LOAD_ERROR)) });
  });
  const oauth = page.google?.accounts?.oauth2;
  const picker = page.google?.picker;
  if (!oauth || !picker) throw new Error(LOAD_ERROR);
  return { oauth, picker };
}

type Google = Awaited<ReturnType<typeof loadGoogle>>;

/** Returns null when the person closes the Google window. */
function signIn(oauth: Google['oauth'], clientId: string, signal: AbortSignal) {
  if (token && token.expiresAt > Date.now() + 5 * 60_000) return token.value;
  return new Promise<string | null>((resolve, reject) => {
    signal.addEventListener('abort', () => resolve(null), { once: true });
    oauth.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      // The same Google project also connects YouTube; this token must not carry that access.
      include_granted_scopes: false,
      callback: (response) => {
        if (response.error === 'access_denied') return resolve(null);
        if (!response.access_token) return reject(new Error('O Google não autorizou o acesso. Tente de novo.'));
        if (!response.scope?.split(' ').includes(SCOPE)) return reject(new Error('Para importar, permita que o Arcsync veja os arquivos que você escolher no Drive.'));
        token = { value: response.access_token, expiresAt: Date.now() + Number(response.expires_in ?? 0) * 1000 };
        resolve(token.value);
      },
      error_callback: ({ type }) => type === 'popup_closed' ? resolve(null)
        : reject(new Error(type === 'popup_failed_to_open' ? 'O navegador bloqueou a janela do Google. Permita pop-ups para o Arcsync e clique de novo.' : 'Não foi possível entrar na conta Google. Tente de novo.')),
    }).requestAccessToken();
  });
}

function choose({ picker }: Google, config: GooglePickerConfig, accessToken: string, maxItems: number, signal: AbortSignal) {
  return new Promise<DriveDocument[] | null>((resolve, reject) => {
    const view = () => new picker.DocsView(picker.ViewId.DOCS).setIncludeFolders(true).setMimeTypes(PICKABLE_TYPES)
      // This permission does not cover thumbnails, so a grid would show blank tiles.
      .setMode(picker.DocsViewMode.LIST);
    const dialog = new picker.PickerBuilder()
      .addView(view())
      .addView(view().setEnableDrives(true))
      .enableFeature(picker.Feature.MULTISELECT_ENABLED)
      .setSelectableMimeTypes(PICKABLE_TYPES)
      .setMaxItems(maxItems)
      .setLocale('pt-BR')
      .setTitle('Escolha fotos, vídeos e a planilha')
      .setAppId(config.appId)
      .setDeveloperKey(config.apiKey)
      .setOAuthToken(accessToken)
      .setCallback(({ action, docs }) => {
        if (action === picker.Action.PICKED) finish(() => resolve(docs?.length ? docs.map(({ id, name }) => ({ id, name })) : null));
        else if (action === picker.Action.CANCEL) finish(() => resolve(null));
        else if (action === picker.Action.ERROR) finish(() => reject(new Error('O Google Drive não respondeu. Tente de novo.')));
      })
      .build();
    const finish = (settle: () => void) => { dialog.setVisible(false); dialog.dispose?.(); settle(); };
    signal.addEventListener('abort', () => finish(() => resolve(null)), { once: true });
    dialog.setVisible(true);
  });
}

/** Opens Google's own window. Returns null when nothing was chosen. */
export async function pickFromDrive(config: GooglePickerConfig, maxItems: number, signal: AbortSignal) {
  const google = await loadGoogle();
  if (signal.aborted) return null;
  const accessToken = await signIn(google.oauth, config.clientId, signal);
  if (!accessToken || signal.aborted) return null;
  return choose(google, config, accessToken, maxItems, signal);
}

/** `fatal` means every other file would fail for the same reason. */
class DriveError extends Error {
  constructor(message: string, readonly fatal = false) { super(message); }
}

async function driveFetch(path: string, accessToken: string, signal: AbortSignal, attempt = 0): Promise<Response> {
  const response = await fetch(`${FILES_URL}/${path}`, { headers: { Authorization: `Bearer ${accessToken}` }, signal });
  if (response.ok) return response;
  const reason = await response.json().then((body) => String(body?.error?.errors?.[0]?.reason ?? ''), () => '');
  if (response.status === 401) {
    token = null;
    throw new DriveError('A autorização do Google expirou. Clique em "Importar do Drive" de novo.', true);
  }
  if (reason === 'accessNotConfigured') throw new DriveError('A Google Drive API não está ativada no projeto do Arcsync no Google Cloud.', true);
  if (attempt < 2 && (response.status === 429 || response.status >= 500 || /rateLimitExceeded/i.test(reason))) {
    await new Promise((resolve) => setTimeout(resolve, 1000 * 2 ** attempt));
    signal.throwIfAborted();
    return driveFetch(path, accessToken, signal, attempt + 1);
  }
  if (reason === 'exportSizeLimitExceeded') throw new DriveError('planilha grande demais para o Google exportar');
  if (response.status === 403 || response.status === 404) throw new DriveError('sem permissão para baixar');
  throw new DriveError('o Google Drive não entregou o arquivo');
}

async function downloadOne(id: string, accessToken: string, signal: AbortSignal) {
  const path = encodeURIComponent(id);
  const info = await driveFetch(`${path}?fields=name,mimeType,size,modifiedTime,capabilities/canDownload&supportsAllDrives=true`, accessToken, signal)
    .then((response) => response.json()) as { name: string; mimeType: string; size?: string; modifiedTime?: string; capabilities?: { canDownload?: boolean } };
  if (info.capabilities?.canDownload === false) throw new DriveError('sem permissão para baixar');
  if (Number(info.size ?? 0) > MAX_POST_BYTES) throw new DriveError('mais de 95 MB');
  const isGoogleSheet = info.mimeType === GOOGLE_SHEET;
  const blob = await driveFetch(isGoogleSheet ? `${path}/export?mimeType=${encodeURIComponent(XLSX)}` : `${path}?alt=media&supportsAllDrives=true`, accessToken, signal)
    .then((response) => response.blob());
  const type = isGoogleSheet ? XLSX : info.mimeType;
  // The importer recognises spreadsheets by extension, which Drive does not require.
  const extension = type === XLSX ? '.xlsx' : type === 'text/csv' ? '.csv' : '';
  const name = extension && !/\.(xlsx|csv)$/i.test(info.name) ? info.name + extension : info.name;
  return new File([blob], name, { type, lastModified: Date.parse(info.modifiedTime ?? '') || 0 });
}

/** Downloads in the chosen order. Files that fail are reported, never thrown. */
export async function downloadFromDrive(documents: DriveDocument[], signal: AbortSignal, onProgress: (done: number) => void) {
  const accessToken = token?.value ?? '';
  const files: (File | undefined)[] = [];
  const failures = new Map<string, string[]>();
  let fatal = '';
  let next = 0;
  let done = 0;
  await Promise.all(Array.from({ length: Math.min(PARALLEL_DOWNLOADS, documents.length) }, async () => {
    while (next < documents.length && !signal.aborted && !fatal) {
      const index = next++;
      const { id, name } = documents[index];
      try {
        files[index] = await downloadOne(id, accessToken, signal);
      } catch (error) {
        if (signal.aborted) return;
        if (error instanceof DriveError && error.fatal) { fatal = error.message; return; }
        const reason = error instanceof DriveError ? error.message : 'a conexão caiu';
        failures.set(reason, [...failures.get(reason) ?? [], name]);
      }
      onProgress(++done);
    }
  }));
  const messages = [...failures].map(([reason, names]) =>
    `Não baixei ${names.slice(0, 3).map((name) => `"${name}"`).join(', ')}${names.length > 3 ? ` e mais ${names.length - 3}` : ''}: ${reason}.`);
  if (fatal) messages.unshift(fatal);
  const received = files.filter((file) => file !== undefined);
  if (signal.aborted) messages.unshift(`Download interrompido: ${received.length} de ${documents.length} arquivos entraram.`);
  return { files: received, messages };
}
