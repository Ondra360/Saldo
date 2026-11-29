CREATE TABLE profile (owner TEXT PRIMARY KEY, settings TEXT NOT NULL DEFAULT '{}', email TEXT, token TEXT, oauth_state TEXT, oauth_until INTEGER, verifier TEXT, last_scan TEXT, cursor TEXT, scan_until INTEGER DEFAULT 0, scan_id TEXT, scan_error TEXT, last_attempt INTEGER DEFAULT 0);
--> statement-breakpoint
CREATE TABLE invoices (id TEXT PRIMARY KEY, owner TEXT NOT NULL, number TEXT NOT NULL, vs TEXT NOT NULL, customer TEXT NOT NULL, amount INTEGER NOT NULL, issued TEXT NOT NULL, due TEXT NOT NULL, description TEXT NOT NULL, paid TEXT, revision TEXT NOT NULL, created TEXT NOT NULL, UNIQUE(owner,number));
--> statement-breakpoint
CREATE INDEX invoice_owner ON invoices(owner,paid);
--> statement-breakpoint
CREATE TABLE findings (id TEXT PRIMARY KEY, owner TEXT NOT NULL, source TEXT NOT NULL, sender TEXT NOT NULL, subject TEXT NOT NULL, received TEXT NOT NULL, facts TEXT NOT NULL, status TEXT NOT NULL, reason TEXT NOT NULL, score INTEGER NOT NULL, invoice TEXT, created TEXT NOT NULL, UNIQUE(owner,source));
--> statement-breakpoint
CREATE INDEX findings_owner ON findings(owner,status);
--> statement-breakpoint
CREATE TABLE history (id TEXT PRIMARY KEY, owner TEXT NOT NULL, invoice TEXT NOT NULL, finding TEXT, kind TEXT NOT NULL, previous TEXT, current TEXT, reason TEXT NOT NULL, score INTEGER, created TEXT NOT NULL, reversed TEXT);
--> statement-breakpoint
CREATE INDEX history_owner ON history(owner,created);
