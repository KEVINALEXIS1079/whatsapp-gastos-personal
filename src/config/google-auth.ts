import { google } from 'googleapis';

export type GoogleAuthCredentials =
  | {
      readonly kind: 'oauth';
      readonly clientId: string;
      readonly clientSecret: string;
      readonly refreshToken: string;
    }
  | {
      readonly kind: 'service_account';
      readonly clientEmail: string;
      readonly privateKey: string;
    };

export function createGoogleAuthClient(
  creds: GoogleAuthCredentials,
  scopes: string[],
) {
  if (creds.kind === 'oauth') {
    const oauth2 = new google.auth.OAuth2(creds.clientId, creds.clientSecret);
    oauth2.setCredentials({ refresh_token: creds.refreshToken });
    return oauth2;
  }

  return new google.auth.JWT({
    email: creds.clientEmail,
    key: creds.privateKey,
    scopes,
  });
}
