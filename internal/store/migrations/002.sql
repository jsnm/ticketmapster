CREATE TABLE logins (
 browser BLOB PRIMARY KEY, state TEXT NOT NULL, nonce TEXT NOT NULL,
 verifier TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE sessions (
 digest BLOB PRIMARY KEY, owner TEXT NOT NULL, label TEXT NOT NULL,
 expires INTEGER NOT NULL
);
CREATE INDEX session_expiry ON sessions(expires);
CREATE INDEX login_expiry ON logins(expires);
PRAGMA user_version=2;
