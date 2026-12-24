// Sessions ended by somebody on purpose (not run out): their device must delete what it keeps, see endSessions().
// Only hashes of dead tokens, without the account they belonged to.
export const MIGRATION_006 = `
CREATE TABLE revoked_sessions (
  token_hash CHAR(64) PRIMARY KEY,
  revoked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX revoked_sessions_age_idx ON revoked_sessions (revoked_at);
`;
