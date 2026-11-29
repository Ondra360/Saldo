CREATE TABLE suppliers (id TEXT PRIMARY KEY, owner TEXT NOT NULL, name TEXT NOT NULL, details TEXT NOT NULL, version TEXT NOT NULL, is_default INTEGER NOT NULL DEFAULT 0, UNIQUE(owner,name));
--> statement-breakpoint
CREATE UNIQUE INDEX supplier_default ON suppliers(owner) WHERE is_default=1;
