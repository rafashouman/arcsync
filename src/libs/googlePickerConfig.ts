export interface GooglePickerConfig {
  clientId: string;
  apiKey: string;
  /** Google Cloud project number: ties the picked files to this app. */
  appId: string;
}

/**
 * Both values are public by design: the browser sends them to Google, which
 * only accepts them from the origins registered in the Google Cloud project.
 */
export function getGooglePickerConfig(env: NodeJS.ProcessEnv = process.env): GooglePickerConfig | null {
  const clientId = env.GOOGLE_PICKER_CLIENT_ID?.trim() ?? '';
  const apiKey = env.GOOGLE_PICKER_API_KEY?.trim() ?? '';
  const appId = /^(\d+)-[\w-]+\.apps\.googleusercontent\.com$/.exec(clientId)?.[1];
  // The OAuth client secret is easy to paste here by mistake and must never reach the browser.
  return appId && apiKey && !apiKey.startsWith('GOCSPX-') ? { clientId, apiKey, appId } : null;
}
