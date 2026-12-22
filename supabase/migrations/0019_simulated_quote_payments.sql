CREATE TABLE IF NOT EXISTS public.simulated_quote_payments (
  quote_id TEXT PRIMARY KEY REFERENCES public.quotes(id),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','validated','refused')),
  payer_name TEXT,
  payment_method TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

ALTER TABLE public.simulated_quote_payments ENABLE ROW LEVEL SECURITY;
