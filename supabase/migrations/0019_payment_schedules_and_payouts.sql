-- Taşeron Puantaj — 0019 Esnek Ödeme Periyotları & Ödendi Takibi

ALTER TABLE public.hr_organizations
  ADD COLUMN IF NOT EXISTS payment_schedule jsonb;

CREATE TABLE IF NOT EXISTS public.hr_payment_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  hr_org_id uuid NOT NULL REFERENCES public.hr_organizations(id) ON DELETE CASCADE,
  workspace_id uuid NOT NULL REFERENCES public.factory_hr_links(id) ON DELETE CASCADE,
  period_start date NOT NULL,
  period_end date NOT NULL,
  expected_pay_date date,
  total_wage_tl numeric(12,2) NOT NULL DEFAULT 0,
  worker_count integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'paid' CHECK (status IN ('paid', 'pending')),
  paid_at timestamptz NOT NULL DEFAULT now(),
  paid_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  note text,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (workspace_id, period_start, period_end)
);

CREATE INDEX IF NOT EXISTS idx_hr_payment_batches_ws ON public.hr_payment_batches (workspace_id, period_start DESC);

ALTER TABLE public.hr_payment_batches ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS hr_payment_batches_select ON public.hr_payment_batches;
CREATE POLICY hr_payment_batches_select ON public.hr_payment_batches
FOR SELECT USING (
  public.auth_is_super_admin()
  OR EXISTS (
    SELECT 1
    FROM public.hr_members hm
    WHERE hm.hr_org_id = hr_payment_batches.hr_org_id
      AND hm.profile_id = auth.uid()
      AND hm.is_active = true
      AND hm.role IN ('org_owner', 'hr_manager')
  )
  OR EXISTS (
    SELECT 1
    FROM public.hr_worker_memberships wm
    WHERE wm.assigned_workspace_id = hr_payment_batches.workspace_id
      AND wm.worker_id = auth.uid()
      AND wm.status = 'active'
  )
);

DROP POLICY IF EXISTS hr_payment_batches_write ON public.hr_payment_batches;
CREATE POLICY hr_payment_batches_write ON public.hr_payment_batches
FOR ALL USING (
  public.auth_is_super_admin()
  OR EXISTS (
    SELECT 1
    FROM public.hr_members hm
    WHERE hm.hr_org_id = hr_payment_batches.hr_org_id
      AND hm.profile_id = auth.uid()
      AND hm.is_active = true
      AND hm.role = 'org_owner'
  )
)
WITH CHECK (
  public.auth_is_super_admin()
  OR EXISTS (
    SELECT 1
    FROM public.hr_members hm
    WHERE hm.hr_org_id = hr_payment_batches.hr_org_id
      AND hm.profile_id = auth.uid()
      AND hm.is_active = true
      AND hm.role = 'org_owner'
  )
);

-- İK Firma Sahibi için ödeme dönemi işaretleme/kaldırma RPC'si
CREATE OR REPLACE FUNCTION public.hr_mark_payment_batch(
  p_workspace_id uuid,
  p_period_start date,
  p_period_end date,
  p_expected_pay_date date,
  p_total_wage_tl numeric,
  p_worker_count integer,
  p_paid boolean,
  p_note text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_org_id uuid;
  v_row public.hr_payment_batches%ROWTYPE;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Oturum açmanız gerekiyor.';
  END IF;

  SELECT hr_org_id INTO v_org_id
  FROM public.factory_hr_links
  WHERE id = p_workspace_id;

  IF v_org_id IS NULL THEN
    RAISE EXCEPTION 'Çalışma alanı bulunamadı.';
  END IF;

  IF NOT public.auth_is_super_admin() AND NOT EXISTS (
    SELECT 1
    FROM public.hr_members hm
    WHERE hm.hr_org_id = v_org_id
      AND hm.profile_id = auth.uid()
      AND hm.is_active = true
      AND hm.role = 'org_owner'
  ) THEN
    RAISE EXCEPTION 'Ödeme dönemini yalnızca İK Firma Sahibi işaretleyebilir.';
  END IF;

  IF NOT p_paid THEN
    DELETE FROM public.hr_payment_batches
    WHERE workspace_id = p_workspace_id
      AND period_start = p_period_start
      AND period_end = p_period_end;

    RETURN jsonb_build_object('paid', false);
  END IF;

  INSERT INTO public.hr_payment_batches (
    hr_org_id,
    workspace_id,
    period_start,
    period_end,
    expected_pay_date,
    total_wage_tl,
    worker_count,
    status,
    paid_at,
    paid_by,
    note
  )
  VALUES (
    v_org_id,
    p_workspace_id,
    p_period_start,
    p_period_end,
    p_expected_pay_date,
    coalesce(p_total_wage_tl, 0),
    coalesce(p_worker_count, 0),
    'paid',
    now(),
    auth.uid(),
    nullif(trim(coalesce(p_note, '')), '')
  )
  ON CONFLICT (workspace_id, period_start, period_end) DO UPDATE SET
    expected_pay_date = EXCLUDED.expected_pay_date,
    total_wage_tl = EXCLUDED.total_wage_tl,
    worker_count = EXCLUDED.worker_count,
    status = 'paid',
    paid_at = now(),
    paid_by = auth.uid(),
    note = EXCLUDED.note
  RETURNING * INTO v_row;

  RETURN to_jsonb(v_row);
END;
$$;
