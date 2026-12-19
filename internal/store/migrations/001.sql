CREATE TABLE IF NOT EXISTS projects (
 owner TEXT NOT NULL,
 repo TEXT NOT NULL,
 revision INTEGER NOT NULL,
 tickets TEXT NOT NULL CHECK(json_valid(tickets)),
 PRIMARY KEY(owner,repo)
);
PRAGMA user_version=1;
