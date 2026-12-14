import { useEffect, useState, type FormEvent } from 'react';
import { Building2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { useToast } from '@/components/ui/Toast';
import { activeTenant, resetActiveTenant, switchActiveTenant } from '@/lib/supabase';
import {
  getTenantCodeFromUrl,
  isTenantRegistryConfigured,
  isTenantSwitchVisible,
  lookupTenantByCode,
} from '@/lib/tenantConfig';

export function TenantSwitchButton() {
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(activeTenant?.tenantCode || '');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    const urlCode = getTenantCodeFromUrl();
    if (!urlCode || !isTenantRegistryConfigured) return;

    // Adres çubuğundaki ?firma= parametresini temizle ki reload döngüsü oluşmasın
    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.delete('firma');
      window.history.replaceState({}, '', nextUrl.toString());
    } catch {
      // ignore history errors
    }

    if (activeTenant?.tenantCode === urlCode) return;

    let cancelled = false;
    setSubmitting(true);
    lookupTenantByCode(urlCode)
      .then((cfg) => {
        if (cancelled) return;
        switchActiveTenant(cfg);
      })
      .catch((err) => {
        if (cancelled) return;
        setSubmitting(false);
        toast.error(err instanceof Error ? err.message : 'Firma sunucusuna bağlanılamadı.');
      });

    return () => {
      cancelled = true;
    };
  }, [toast]);

  async function handleConnect(e: FormEvent) {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);
    try {
      const cfg = await lookupTenantByCode(code);
      toast.success(`${cfg.companyName} sunucusuna bağlanılıyor...`);
      switchActiveTenant(cfg);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Firma kodu doğrulanamadı.');
      setSubmitting(false);
    }
  }

  return (
    <>
      {activeTenant ? (
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-950">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 shrink-0 text-emerald-700" />
            <span>
              <strong>{activeTenant.companyName}</strong> ({activeTenant.tenantCode}) özel
              veritabanı
            </span>
          </div>
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="cursor-pointer font-bold text-emerald-800 underline hover:text-emerald-950"
          >
            Değiştir
          </button>
        </div>
      ) : isTenantSwitchVisible ? (
        <div className="mb-4 flex justify-end">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="inline-flex cursor-pointer items-center gap-1.5 text-xs font-semibold text-slate-600 underline hover:text-slate-900"
          >
            <Building2 className="h-3.5 w-3.5" />
            <span>Kurumsal Firma Kodu ile Bağlan</span>
          </button>
        </div>
      ) : null}

      <Modal
        open={open}
        title="Kurumsal Firma Sunucusu (Dedicated DB)"
        onClose={() => {
          if (submitting) return;
          setOpen(false);
        }}
      >
        <form onSubmit={handleConnect} className="space-y-4">
          <p className="text-sm text-gray-600">
            Size özel ayrılmış şirket veritabanına bağlanmak için İK yöneticinizin paylaştığı{' '}
            <strong>Firma Kodu</strong>nu girin.
          </p>
          <Input
            label="Firma Kodu"
            placeholder="Örn. AYROVA"
            maxLength={24}
            value={code}
            onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g, ''))}
            required
          />
          <div className="flex flex-wrap justify-between gap-2">
            {activeTenant ? (
              <Button
                type="button"
                variant="secondary"
                disabled={submitting}
                onClick={() => resetActiveTenant()}
              >
                <RefreshCw className="h-4 w-4" />
                <span>Varsayılan Sunucuya Dön</span>
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={submitting}>
              {submitting ? 'Bağlanılıyor...' : 'Sunucuya Bağlan'}
            </Button>
          </div>
        </form>
      </Modal>
    </>
  );
}
