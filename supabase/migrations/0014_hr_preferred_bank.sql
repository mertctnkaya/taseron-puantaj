-- Taşeron Puantaj — 0014 İK Tercih Edilen Banka ve Çalışan Belge Silme İzni

-- 1. İK organizasyonuna çalışılan / ödeme yapılacak banka alanı
ALTER TABLE public.hr_organizations
  ADD COLUMN IF NOT EXISTS preferred_bank text;

-- 2. Çalışanların kendi yükledikleri belgeleri silebilmesi
DROP POLICY IF EXISTS worker_docs_delete ON public.worker_documents;
CREATE POLICY worker_docs_delete ON public.worker_documents
  FOR DELETE USING (
    worker_id = auth.uid()
    OR public.auth_is_super_admin()
  );

GRANT DELETE ON public.worker_documents TO authenticated, service_role;
