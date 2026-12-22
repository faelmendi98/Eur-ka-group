CREATE TABLE finance_commission_settings (
  id TEXT PRIMARY KEY CHECK (id = 'commission'),
  settings_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0)
);

INSERT INTO finance_commission_settings (id, settings_json, revision)
VALUES ('commission', '{"eurekaBasisPoints":null,"tradeBasisPoints":{}}', 0);
