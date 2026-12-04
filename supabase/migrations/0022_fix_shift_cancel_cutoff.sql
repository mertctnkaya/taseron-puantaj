-- Taşeron Puantaj — 0022 Vardiya Son İptal Saati (Önceki Akşam) Düzeltmesi
-- Örn. 10:00 vardiyası için 20:30 veya 23:00 son iptal saati aynı gün akşamına değil bir önceki akşama ait olmalıdır.

UPDATE public.shift_instances
SET cancel_cutoff_at = cancel_cutoff_at - INTERVAL '1 day'
WHERE cancel_cutoff_at > ((shift_date + planned_start_time) AT TIME ZONE 'Europe/Istanbul');
