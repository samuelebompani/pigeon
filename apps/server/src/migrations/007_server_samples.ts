// How the machine is doing, a row every five minutes, for the admin page. Only numbers, kept for a week.
export const MIGRATION_007 = `
CREATE TABLE server_samples (
  at TIMESTAMPTZ PRIMARY KEY DEFAULT NOW(),
  cpu SMALLINT NOT NULL,
  memory SMALLINT NOT NULL,
  online INTEGER NOT NULL,
  requests INTEGER NOT NULL,
  errors INTEGER NOT NULL,
  response_ms INTEGER NOT NULL,
  logins INTEGER NOT NULL,
  failed_logins INTEGER NOT NULL,
  signups INTEGER NOT NULL
);
`;
