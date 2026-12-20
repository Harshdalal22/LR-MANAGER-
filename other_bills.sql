-- SQL script to create Other Bills (Custom GST Tax Invoices) table for Super Admin
-- Run this in your Supabase SQL Editor

CREATE TABLE IF NOT EXISTS public.other_bills (
    id UUID DEFAULT gen_random_uuid() PRIMARY KEY,
    bill_no TEXT NOT NULL,
    bill_date DATE NOT NULL,
    seller_name TEXT NOT NULL DEFAULT '',
    buyer_name TEXT NOT NULL DEFAULT '',
    total_amount NUMERIC NOT NULL DEFAULT 0,
    status TEXT NOT NULL DEFAULT 'Draft',
    payload JSONB NOT NULL,
    user_id UUID REFERENCES auth.users(id),
    created_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL,
    updated_at TIMESTAMP WITH TIME ZONE DEFAULT timezone('utc'::text, now()) NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_other_bills_user_id ON public.other_bills(user_id);
CREATE INDEX IF NOT EXISTS idx_other_bills_bill_date ON public.other_bills(bill_date DESC);

-- Enable Row Level Security
ALTER TABLE public.other_bills ENABLE ROW LEVEL SECURITY;

-- Owner policy
DROP POLICY IF EXISTS "Users can manage their own other bills" ON public.other_bills;
CREATE POLICY "Users can manage their own other bills" ON public.other_bills FOR ALL
USING (auth.uid() = user_id)
WITH CHECK (auth.uid() = user_id);

-- Super Admin policy (admin@ssk.com) if is_super_admin() helper exists
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname = 'is_super_admin'
  ) THEN
    EXECUTE 'DROP POLICY IF EXISTS "Super admin full access other bills" ON public.other_bills';
    EXECUTE 'CREATE POLICY "Super admin full access other bills" ON public.other_bills FOR ALL USING (public.is_super_admin()) WITH CHECK (public.is_super_admin())';
  END IF;
END $$;

-- Refresh schema cache
NOTIFY pgrst, 'reload config';
