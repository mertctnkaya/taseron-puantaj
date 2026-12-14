-- Taşeron Puantaj — Merkezi Tenant Registry (Sıfır Kişisel Veri / Zero PII)
-- Opsiyonel "Kurumsal Özel Veritabanı" satın alan İK firmalarının (BYOS Supabase veya Self-Hosted VPS)
-- URL ve anon key yönlendirmesini tutar. Ekstra Supabase projesi açmadan ana DB içine de kurulabilir.
-- Bu tabloda hiçbir çalışan, telefon, TC Kimlik, IBAN veya puantaj kaydı bulunmaz.

CREATE TABLE IF NOT EXISTS public.tenants (
  tenant_code text PRIMARY KEY CHECK (tenant_code ~ '^[A-Z0-9_-]{3,24}$'),
  company_display_name text NOT NULL,
  supabase_url text NOT NULL CHECK (supabase_url ~ '^https://[a-z0-9-]+(\.[a-z0-9-]+)+$'),
  supabase_anon_key text NOT NULL CHECK (char_length(supabase_anon_key) > 40),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.tenants ENABLE ROW LEVEL SECURITY;

-- Doğrudan tablo okuması anon ve authenticated için tamamen kapalıdır (yalnızca tekil kod araması)
CREATE OR REPLACE FUNCTION public.lookup_tenant_by_code(p_code text)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_clean text := upper(trim(coalesce(p_code, '')));
  v_row public.tenants%ROWTYPE;
BEGIN
  IF v_clean !~ '^[A-Z0-9_-]{3,24}$' THEN
    RETURN jsonb_build_object('found', false, 'reason', 'invalid_format');
  END IF;

  SELECT *
  INTO v_row
  FROM public.tenants
  WHERE tenant_code = v_clean
    AND is_active = true
  LIMIT 1;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('found', false, 'reason', 'not_found');
  END IF;

  RETURN jsonb_build_object(
    'found', true,
    'tenant_code', v_row.tenant_code,
    'company_display_name', v_row.company_display_name,
    'supabase_url', v_row.supabase_url,
    'supabase_anon_key', v_row.supabase_anon_key
  );
END;
$$;

REVOKE ALL ON FUNCTION public.lookup_tenant_by_code(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.lookup_tenant_by_code(text) TO anon, authenticated;
