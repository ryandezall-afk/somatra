import { fetch as tauriFetch } from '@tauri-apps/plugin-http';
import { isNativeTauriApp } from './platform';

/**
 * Uses Tauri's native HTTP client inside Tauri Desktop/Mobile shells to avoid WebView CORS
 * issues when talking to self-hosted Power of Simple or Custom Supabase endpoints,
 * falling back cleanly to browser fetch on web and Node tests.
 */
export async function nativeFetch(
  input: RequestInfo | URL,
  init?: RequestInit & { connectTimeout?: number }
): Promise<Response> {
  if (isNativeTauriApp()) {
    return tauriFetch(input, {
      connectTimeout: 15000,
      redirect: 'follow',
      ...init,
    });
  }
  return globalThis.fetch(input, { redirect: 'follow', ...init });
}
