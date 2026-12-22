CREATE TABLE IF NOT EXISTS public.finance_commission_settings (
  id TEXT PRIMARY KEY CHECK (id = 'commission'),
  settings_json TEXT NOT NULL,
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0)
);

ALTER TABLE public.finance_commission_settings ENABLE ROW LEVEL SECURITY;

INSERT INTO public.finance_commission_settings (id, settings_json, revision)
VALUES ('commission', '{"eurekaBasisPoints":null,"tradeBasisPoints":{}}', 0)
ON CONFLICT (id) DO NOTHING;
