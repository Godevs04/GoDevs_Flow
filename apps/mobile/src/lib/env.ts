import { SITE_URL } from '@godevsflow/shared/site';
import Constants from 'expo-constants';

const extra = (Constants.expoConfig?.extra ?? {}) as { env?: string; apiUrl?: string };

export const APP_ENV = extra.env ?? 'development';
export const API_ORIGIN = extra.apiUrl ?? 'http://127.0.0.1:4000';
export const API_BASE = `${API_ORIGIN}/api/v1`;
/** Public pages on the website; the stores require the app to link to them. */
export const SITE = SITE_URL;
export const APP_VERSION = Constants.expoConfig?.version ?? '';
