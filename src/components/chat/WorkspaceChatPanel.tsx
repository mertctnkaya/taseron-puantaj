import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Clock,
  Lock,
  MessageSquare,
  Pin,
  PinOff,
  Send,
  ShieldCheck,
  Trash2,
  Unlock,
} from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { useToast } from '@/components/ui/Toast';
import { useAuth } from '@/features/auth/AuthContext';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import { trimTimeNullable } from '@/lib/supabaseMappers';
import type { ChatMessage } from '@/types/database';

const DEMO_CHAT_KEY = 'taseron_puantaj_demo_chat_v1';

interface WorkspaceChatPanelProps {
  workspaceId: string;
  factoryName: string;
  chatEnabled: boolean;
  chatAutoCloseTime: string | null;
  isHrView: boolean;
  canModerate?: boolean;
  onUpdateChatSettings?: (chatEnabled: boolean, autoCloseTime: string | null) => Promise<void>;
}

function loadDemoChat(workspaceId: string): ChatMessage[] {
  try {
    const raw = localStorage.getItem(DEMO_CHAT_KEY);
    if (!raw) return [];
    const all = JSON.parse(raw) as ChatMessage[];
    return all.filter((m) => m.workspace_id === workspaceId);
  } catch {
    return [];
  }
}

function saveDemoChatForWorkspace(workspaceId: string, list: ChatMessage[]): void {
  try {
    const raw = localStorage.getItem(DEMO_CHAT_KEY);
    const others = raw
      ? (JSON.parse(raw) as ChatMessage[]).filter((m) => m.workspace_id !== workspaceId)
      : [];
    localStorage.setItem(DEMO_CHAT_KEY, JSON.stringify([...others, ...list]));
  } catch {
    // ignore storage errors
  }
}

function getCurrentHHMM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function isPastAutoClose(autoCloseHHMM: string | null, currentHHMM: string): boolean {
  if (!autoCloseHHMM) return false;
  const clean = trimTimeNullable(autoCloseHHMM);
  if (!clean) return false;
  return currentHHMM >= clean;
}

export function WorkspaceChatPanel({
  workspaceId,
  factoryName,
  chatEnabled,
  chatAutoCloseTime,
  isHrView,
  canModerate = false,
  onUpdateChatSettings,
}: WorkspaceChatPanelProps) {
  const { user } = useAuth();
  const toast = useToast();

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [body, setBody] = useState('');
  const [liveChatEnabled, setLiveChatEnabled] = useState(chatEnabled);
  const [liveAutoCloseTime, setLiveAutoCloseTime] = useState<string | null>(
    trimTimeNullable(chatAutoCloseTime),
  );
  const [nowHHMM, setNowHHMM] = useState<string>(() => getCurrentHHMM());
  const [autoCloseInput, setAutoCloseInput] = useState(trimTimeNullable(chatAutoCloseTime) || '');
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setLiveChatEnabled(chatEnabled);
  }, [chatEnabled]);

  useEffect(() => {
    const clean = trimTimeNullable(chatAutoCloseTime);
    setLiveAutoCloseTime(clean);
    setAutoCloseInput(clean || '');
  }, [chatAutoCloseTime]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNowHHMM(getCurrentHHMM());
    }, 10_000);
    return () => window.clearInterval(timer);
  }, []);

  const fetchMessages = useCallback(async () => {
    if (!workspaceId) {
      setMessages([]);
      setLoading(false);
      return;
    }

    if (!isSupabaseConfigured || !supabase) {
      setMessages(loadDemoChat(workspaceId));
      setLoading(false);
      return;
    }

    const { data, error } = await supabase
      .from('chat_messages_safe')
      .select('*')
      .eq('workspace_id', workspaceId)
      .order('created_at', { ascending: true })
      .limit(150);

    if (!error && data) {
      setMessages(data as ChatMessage[]);
    }
    setLoading(false);
  }, [workspaceId]);

  useEffect(() => {
    setLoading(true);
    fetchMessages();
  }, [fetchMessages]);

  // Supabase Realtime aboneliği (mesajlar + sohbet açık/kapalı/otomatik saat ayarları)
  useEffect(() => {
    if (!isSupabaseConfigured || !supabase || !workspaceId) return;

    const channel = supabase
      .channel(`workspace-chat-${workspaceId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'chat_messages',
          filter: `workspace_id=eq.${workspaceId}`,
        },
        () => {
          fetchMessages();
        },
      )
      .on(
        'postgres_changes',
        {
          event: 'UPDATE',
          schema: 'public',
          table: 'factory_hr_links',
          filter: `id=eq.${workspaceId}`,
        },
        (payload) => {
          const row = payload.new as {
            chat_enabled?: boolean;
            chat_auto_close_time?: string | null;
          };
          if (typeof row.chat_enabled === 'boolean') {
            setLiveChatEnabled(row.chat_enabled);
          }
          if (row.chat_auto_close_time !== undefined) {
            const clean = trimTimeNullable(row.chat_auto_close_time);
            setLiveAutoCloseTime(clean);
            setAutoCloseInput(clean || '');
          }
        },
      )
      .subscribe();

    return () => {
      supabase?.removeChannel(channel);
    };
  }, [workspaceId, fetchMessages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  const autoClosed = isPastAutoClose(liveAutoCloseTime, nowHHMM);
  const workerCanWrite = liveChatEnabled && !autoClosed;
  const canSend = isHrView || workerCanWrite;

  const visibleMessages = messages.filter((m) => !m.is_deleted);
  const pinnedMessages = visibleMessages.filter((m) => m.is_pinned);

  async function handleSend(e: FormEvent) {
    e.preventDefault();
    const trimmed = body.trim();
    if (!trimmed || !workspaceId || !user || !canSend || busyAction) return;

    setBusyAction('send');
    try {
      if (isSupabaseConfigured && supabase) {
        const { error } = await supabase.from('chat_messages').insert({
          workspace_id: workspaceId,
          sender_id: user.id,
          body: trimmed,
        });
        if (error) throw new Error(error.message);
        setBody('');
        await fetchMessages();
        return;
      }

      const nextMsg: ChatMessage = {
        id: `msg-${Date.now()}`,
        workspace_id: workspaceId,
        sender_id: user.id,
        sender_name: user.full_name,
        sender_role: user.system_role,
        body: trimmed,
        is_deleted: false,
        is_pinned: false,
        created_at: new Date().toISOString(),
      };
      const updated = [...messages, nextMsg];
      saveDemoChatForWorkspace(workspaceId, updated);
      setMessages(updated);
      setBody('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Mesaj gönderilemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleTogglePin(msg: ChatMessage) {
    if (!canModerate || busyAction) return;
    setBusyAction(`pin-${msg.id}`);
    try {
      const nextPinned = !msg.is_pinned;
      if (isSupabaseConfigured && supabase) {
        const { error } = await supabase
          .from('chat_messages')
          .update({ is_pinned: nextPinned })
          .eq('id', msg.id);
        if (error) throw new Error(error.message);
      } else {
        const updated = messages.map((m) =>
          m.id === msg.id ? { ...m, is_pinned: nextPinned } : m,
        );
        saveDemoChatForWorkspace(workspaceId, updated);
      }
      setMessages((prev) =>
        prev.map((m) => (m.id === msg.id ? { ...m, is_pinned: nextPinned } : m)),
      );
      toast.success(nextPinned ? 'Mesaj sabitlendi.' : 'Sabitleme kaldırıldı.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'İşlem başarısız.');
    } finally {
      setBusyAction(null);
    }
  }

  async function handleSoftDelete(msg: ChatMessage) {
    if (!canModerate || busyAction) return;
    setBusyAction(`del-${msg.id}`);
    try {
      if (isSupabaseConfigured && supabase) {
        const { error } = await supabase
          .from('chat_messages')
          .update({ is_deleted: true, deleted_by: user?.id || null })
          .eq('id', msg.id);
        if (error) throw new Error(error.message);
      } else {
        const updated = messages.map((m) => (m.id === msg.id ? { ...m, is_deleted: true } : m));
        saveDemoChatForWorkspace(workspaceId, updated);
      }
      setMessages((prev) => prev.map((m) => (m.id === msg.id ? { ...m, is_deleted: true } : m)));
      toast.success('Mesaj sohbetten kaldırıldı.');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Mesaj silinemedi.');
    } finally {
      setBusyAction(null);
    }
  }

  if (!workspaceId) {
    return (
      <Card>
        <p className="text-sm text-gray-600">
          Sohbeti görüntülemek için aktif bir fabrika çalışma alanı seçili olmalıdır.
        </p>
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <MessageSquare className="h-6 w-6 text-slate-800" />
            <h1 className="text-2xl font-bold text-gray-900">Fabrika Sohbeti</h1>
            <Badge tone={workerCanWrite ? 'success' : 'warning'}>
              {!liveChatEnabled
                ? 'Kapalı (Salt Okunur)'
                : autoClosed
                  ? `Otomatik Kapandı (${liveAutoCloseTime})`
                  : 'Canlı / Açık'}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-gray-600">{factoryName}</p>
        </div>

        <div className="flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs font-medium text-gray-700">
          <ShieldCheck className="h-4 w-4 shrink-0 text-green-700" />
          <span>KVKK: Sohbette telefon numaraları diğer çalışanlara gizlidir.</span>
        </div>
      </div>

      {/* İK Sohbet Kontrol Barı */}
      {isHrView && canModerate && onUpdateChatSettings ? (
        <Card>
          <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant={liveChatEnabled ? 'danger' : 'success'}
                disabled={busyAction !== null}
                onClick={async () => {
                  if (busyAction) return;
                  setBusyAction('toggle-chat');
                  try {
                    const nextEnabled = !liveChatEnabled;
                    await onUpdateChatSettings(nextEnabled, autoCloseInput || null);
                    setLiveChatEnabled(nextEnabled);
                    toast.success(
                      nextEnabled
                        ? 'Fabrika sohbeti çalışanlara açıldı.'
                        : 'Fabrika sohbeti çalışanlara kapatıldı (salt okunur).',
                    );
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : 'Sohbet ayarı güncellenemedi.');
                  } finally {
                    setBusyAction(null);
                  }
                }}
              >
                {liveChatEnabled ? <Lock className="h-4 w-4" /> : <Unlock className="h-4 w-4" />}
                <span>
                  {busyAction === 'toggle-chat'
                    ? 'Kaydediliyor...'
                    : liveChatEnabled
                      ? 'Sohbeti Kapat'
                      : 'Sohbeti Aç'}
                </span>
              </Button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Clock className="h-4 w-4 text-gray-500" />
              <label className="text-xs font-semibold text-gray-700">
                Otomatik Kapanma Saati (Opsiyonel):
              </label>
              <input
                type="time"
                value={autoCloseInput}
                onChange={(e) => setAutoCloseInput(e.target.value)}
                className="min-h-[40px] rounded-lg border border-gray-300 bg-white px-2.5 text-sm font-semibold"
              />
              <Button
                type="button"
                variant="secondary"
                disabled={busyAction !== null}
                onClick={async () => {
                  if (busyAction) return;
                  setBusyAction('save-autoclose');
                  try {
                    const nextTime = autoCloseInput || null;
                    await onUpdateChatSettings(liveChatEnabled, nextTime);
                    setLiveAutoCloseTime(nextTime);
                    setNowHHMM(getCurrentHHMM());
                    toast.success(
                      nextTime
                        ? `Otomatik kapanma saati ${nextTime} olarak kaydedildi.`
                        : 'Otomatik kapanma saati kaldırıldı.',
                    );
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : 'Saat kaydedilemedi.');
                  } finally {
                    setBusyAction(null);
                  }
                }}
              >
                {busyAction === 'save-autoclose' ? 'Kaydediliyor...' : 'Saati Kaydet'}
              </Button>
              {liveAutoCloseTime ? (
                <Button
                  type="button"
                  variant="secondary"
                  disabled={busyAction !== null}
                  onClick={async () => {
                    if (busyAction) return;
                    setBusyAction('clear-autoclose');
                    try {
                      await onUpdateChatSettings(liveChatEnabled, null);
                      setAutoCloseInput('');
                      setLiveAutoCloseTime(null);
                      toast.success('Otomatik kapanma saati kaldırıldı.');
                    } catch (err) {
                      toast.error(err instanceof Error ? err.message : 'Saat kaldırılamadı.');
                    } finally {
                      setBusyAction(null);
                    }
                  }}
                >
                  Temizle
                </Button>
              ) : null}
            </div>
          </div>
        </Card>
      ) : null}

      {/* Sabitlenmiş Mesajlar */}
      {pinnedMessages.length > 0 ? (
        <div className="space-y-1.5 rounded-xl border border-amber-200 bg-amber-50 p-3">
          <div className="flex items-center gap-1.5 text-xs font-bold uppercase text-amber-900">
            <Pin className="h-3.5 w-3.5" />
            <span>Sabitlenen Mesajlar ({pinnedMessages.length})</span>
          </div>
          {pinnedMessages.map((pm) => (
            <div
              key={`pin-${pm.id}`}
              className="flex items-start justify-between gap-2 rounded-lg bg-white/80 px-3 py-2 text-xs text-gray-800"
            >
              <div>
                <span className="font-bold text-gray-900">{pm.sender_name}: </span>
                <span>{pm.body}</span>
              </div>
              {canModerate ? (
                <button
                  type="button"
                  disabled={busyAction !== null}
                  onClick={() => handleTogglePin(pm)}
                  title="Sabitlemeyi Kaldır"
                  className="cursor-pointer text-amber-800 hover:text-red-700"
                >
                  <PinOff className="h-3.5 w-3.5" />
                </button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {/* Mesaj Listesi */}
      <Card>
        <div className="h-[420px] space-y-2.5 overflow-y-auto pr-1">
          {loading ? (
            <div className="py-12 text-center text-sm font-medium text-gray-500">
              Sohbet yükleniyor...
            </div>
          ) : visibleMessages.length === 0 ? (
            <div className="py-16 text-center text-sm text-gray-500">
              Henüz mesaj yok. Fabrika ekibiyle iletişime geçmek için mesaj yazabilirsiniz.
            </div>
          ) : (
            visibleMessages.map((msg) => {
              const isMine = msg.sender_id === user?.id;
              const isSenderHr = msg.sender_role === 'hr' || msg.sender_role === 'super_admin';
              const timeStr = new Date(msg.created_at).toLocaleTimeString('tr-TR', {
                hour: '2-digit',
                minute: '2-digit',
              });

              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isMine ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-xl border px-3.5 py-2.5 text-sm sm:max-w-[70%] ${
                      isMine
                        ? 'border-slate-800 bg-slate-800 text-white'
                        : isSenderHr
                          ? 'border-amber-200 bg-amber-50 text-gray-900'
                          : 'border-gray-200 bg-gray-50 text-gray-900'
                    }`}
                  >
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span
                        className={`font-bold ${isMine ? 'text-slate-200' : 'text-gray-700'}`}
                      >
                        {msg.sender_name}
                        {isSenderHr ? ' (İK)' : ''}
                      </span>
                      <span className={isMine ? 'text-slate-300' : 'text-gray-400'}>{timeStr}</span>
                    </div>
                    <p className="whitespace-pre-wrap break-words leading-relaxed">{msg.body}</p>

                    {canModerate ? (
                      <div
                        className={`mt-2 flex items-center justify-end gap-2 border-t pt-1.5 text-[11px] ${
                          isMine ? 'border-slate-700' : 'border-gray-200'
                        }`}
                      >
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => handleTogglePin(msg)}
                          className={`inline-flex cursor-pointer items-center gap-1 hover:underline ${
                            isMine ? 'text-slate-200' : 'text-slate-700'
                          }`}
                        >
                          {msg.is_pinned ? (
                            <>
                              <PinOff className="h-3 w-3" />
                              <span>Sabitten Çıkar</span>
                            </>
                          ) : (
                            <>
                              <Pin className="h-3 w-3" />
                              <span>Sabitle</span>
                            </>
                          )}
                        </button>
                        <button
                          type="button"
                          disabled={busyAction !== null}
                          onClick={() => handleSoftDelete(msg)}
                          className={`inline-flex cursor-pointer items-center gap-1 hover:underline ${
                            isMine ? 'text-red-300' : 'text-red-700'
                          }`}
                        >
                          <Trash2 className="h-3 w-3" />
                          <span>Sil</span>
                        </button>
                      </div>
                    ) : null}
                  </div>
                </div>
              );
            })
          )}
          <div ref={endRef} />
        </div>

        {/* Mesaj Yazma Kutusu veya Salt Okunur Bilgi */}
        <div className="mt-4 space-y-2 border-t border-gray-200 pt-3">
          {isHrView && !workerCanWrite ? (
            <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
              <Lock className="h-4 w-4 shrink-0" />
              <span>
                {!liveChatEnabled
                  ? 'Sohbet çalışanlara kapalı (yalnızca İK mesaj yazabilir).'
                  : `Otomatik kapanma saati (${liveAutoCloseTime}) geçtiği için çalışanlara salt okunurdur (yalnızca İK yazabilir).`}
              </span>
            </div>
          ) : null}

          {canSend ? (
            <form onSubmit={handleSend} className="flex flex-col gap-2 sm:flex-row">
              <input
                type="text"
                value={body}
                onChange={(e) => setBody(e.target.value)}
                placeholder="Fabrika sohbetine mesaj yazın (telefon numaranız gizlenir)..."
                maxLength={600}
                className="min-h-[48px] flex-1 rounded-lg border border-gray-300 bg-white px-3.5 text-base text-gray-900 focus:border-slate-700 focus:outline-none"
              />
              <Button type="submit" disabled={!body.trim() || busyAction === 'send'}>
                <Send className="h-4 w-4" />
                <span>{busyAction === 'send' ? 'Gönderiliyor...' : 'Gönder'}</span>
              </Button>
            </form>
          ) : (
            <div className="flex items-center gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm font-semibold text-amber-900">
              <Lock className="h-4 w-4 shrink-0" />
              <span>
                {!liveChatEnabled
                  ? 'Sohbet İK yöneticiniz tarafından şu an kapatılmıştır (salt okunur).'
                  : `Otomatik kapanma saati (${liveAutoCloseTime}) nedeniyle sohbet kapatıldı.`}
              </span>
            </div>
          )}
        </div>
      </Card>
    </div>
  );
}
