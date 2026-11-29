CREATE TABLE contacts (id TEXT PRIMARY KEY, owner TEXT NOT NULL, identity TEXT NOT NULL, name TEXT NOT NULL, details TEXT NOT NULL, version TEXT NOT NULL, UNIQUE(owner,identity));
--> statement-breakpoint
ALTER TABLE invoices ADD COLUMN contact_id TEXT;
--> statement-breakpoint
ALTER TABLE invoices ADD COLUMN received INTEGER NOT NULL DEFAULT 0;
--> statement-breakpoint
ALTER TABLE history ADD COLUMN payment_amount INTEGER;
--> statement-breakpoint
ALTER TABLE history ADD COLUMN payment_date TEXT;
--> statement-breakpoint
UPDATE invoices SET received=amount WHERE paid IS NOT NULL;
--> statement-breakpoint
UPDATE history SET payment_amount=(SELECT amount FROM invoices WHERE id=history.invoice AND owner=history.owner), payment_date=current WHERE kind IN ('manual','confirmed','auto') AND current IS NOT NULL;
--> statement-breakpoint
INSERT INTO contacts(id,owner,identity,name,details,version)
SELECT lower(hex(randomblob(16))),owner,'name:'||lower(trim(customer)),customer,json_object('note',coalesce(json_extract(document,'$.buyerDetails'),'')),lower(hex(randomblob(16)))
FROM (SELECT invoices.*,row_number() OVER(PARTITION BY owner,lower(trim(customer)) ORDER BY created DESC,id DESC) AS pos FROM invoices) WHERE pos=1;
--> statement-breakpoint
UPDATE invoices SET contact_id=(SELECT id FROM contacts WHERE owner=invoices.owner AND identity='name:'||lower(trim(invoices.customer)));

