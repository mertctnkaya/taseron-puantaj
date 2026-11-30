-- Taşeron Puantaj — 0008 Durak Envanterindeki Eski Analiz Notlarını ve Kişi Sayılarını Temizle
UPDATE public.master_stops
SET notes = NULL,
    unique_worker_count = 0;
