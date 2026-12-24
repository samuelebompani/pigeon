import { APP_URL } from '../config';

/** Opens my card in the app, or in the web app where it is not installed. The @ tells it apart from a group code. */
export const personalLink = (username: string): string => `${APP_URL}/invite/@${username}`;
