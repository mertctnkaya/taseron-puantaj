-- Taşeron Puantaj — 0015 Faz 3 Kontrollü Realtime Sohbet & Moderasyon

-- 1. Sabitlenen mesaj desteği
ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS is_pinned boolean NOT NULL DEFAULT false;

-- 2. KVKK Korumalı Görünümü güncelle (yalnızca ad-soyad ve rol döner; telefon/TC/IBAN dönmez)
DROP VIEW IF EXISTS public.chat_messages_safe;
CREATE VIEW public.chat_messages_safe AS
SELECT
  cm.id,
  cm.workspace_id,
  cm.sender_id,
  p.full_name AS sender_name,
  p.system_role AS sender_role,
  cm.body,
  cm.is_deleted,
  cm.is_pinned,
  cm.created_at
FROM public.chat_messages cm
JOIN public.profiles p ON p.id = cm.sender_id
WHERE
  public.auth_is_super_admin()
  OR public.auth_is_workspace_hr(cm.workspace_id)
  OR public.auth_is_workspace_worker(cm.workspace_id);

GRANT SELECT ON public.chat_messages_safe TO authenticated, service_role;

-- 3. İK yöneticilerinin sohbet mesajlarını silebilmesi (soft-delete) ve sabitleyebilmesi
DROP POLICY IF EXISTS chat_update_hr ON public.chat_messages;
CREATE POLICY chat_update_hr ON public.chat_messages
  FOR UPDATE USING (
    public.auth_is_super_admin()
    OR public.auth_is_workspace_hr(workspace_id)
  )
  WITH CHECK (
    public.auth_is_super_admin()
    OR public.auth_is_workspace_hr(workspace_id)
  );

GRANT SELECT, INSERT, UPDATE ON public.chat_messages TO authenticated, service_role;

-- 4. İK'nın çalışma alanı sohbetini açıp kapatabilmesi + otomatik kapanma saati RPC
CREATE OR REPLACE FUNCTION public.hr_update_workspace_chat_settings(
  p_workspace_id uuid,
  p_chat_enabled boolean,
  p_auto_close_time time DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT (public.auth_is_super_admin() OR public.auth_is_workspace_hr(p_workspace_id)) THEN
    RAISE EXCEPTION 'Yetkisiz işlem.';
  END IF;

  UPDATE public.factory_hr_links
  SET
    chat_enabled = COALESCE(p_chat_enabled, chat_enabled),
    chat_auto_close_time = p_auto_close_time
  WHERE id = p_workspace_id;
END;
$$;

GRANT EXECUTE ON FUNCTION public.hr_update_workspace_chat_settings(uuid, boolean, time) TO authenticated, service_role;

-- 5. Supabase Realtime yayını
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.chat_messages;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.factory_hr_links;
EXCEPTION
  WHEN duplicate_object THEN NULL;
  WHEN undefined_object THEN NULL;
END $$;
