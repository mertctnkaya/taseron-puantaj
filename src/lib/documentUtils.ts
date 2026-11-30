import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type { DocType, WorkerDocument } from '@/types/database';

export const DOC_TYPE_LABELS: Record<DocType, string> = {
  adli_sicil: 'Adli Sicil Kaydı',
  nufus_kayit: 'Nüfus Kayıt Örneği',
  kimlik_on: 'Kimlik Ön Yüz',
  kimlik_arka: 'Kimlik Arka Yüz',
  saglik_raporu: 'Sağlık Raporu',
  isg_belgesi: 'İSG Eğitim Belgesi',
  diger: 'Diğer Belge',
};

/**
 * 11 haneli T.C. Kimlik Numarası algoritma doğrulaması.
 */
export function isValidTcKimlikNo(tc: string): boolean {
  const clean = tc.trim();
  if (!/^[1-9][0-9]{10}$/.test(clean)) return false;
  const digits = clean.split('').map(Number);
  const oddSum = digits[0] + digits[2] + digits[4] + digits[6] + digits[8];
  const evenSum = digits[1] + digits[3] + digits[5] + digits[7];
  const d10 = ((oddSum * 7 - evenSum) % 10 + 10) % 10;
  if (d10 !== digits[9]) return false;
  const firstTenSum = digits.slice(0, 10).reduce((acc, v) => acc + v, 0);
  return firstTenSum % 10 === digits[10];
}

function fileToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Dosya okunamadı.'));
    reader.readAsDataURL(file);
  });
}

export async function uploadWorkerDocument(
  workerId: string,
  docType: DocType,
  file: File,
): Promise<WorkerDocument> {
  if (file.size > 8 * 1024 * 1024) {
    throw new Error('Dosya boyutu en fazla 8 MB olabilir.');
  }

  const nowIso = new Date().toISOString();
  if (!isSupabaseConfigured || !supabase) {
    const dataUrl = await fileToDataUrl(file);
    return {
      id: `doc-${Date.now()}`,
      worker_id: workerId,
      doc_type: docType,
      storage_path: `demo/${workerId}/${docType}_${file.name}`,
      file_name: file.name,
      mime_type: file.type || 'application/octet-stream',
      uploaded_at: nowIso,
      verified_by_hr_id: null,
      verified_at: null,
      demo_data_url: dataUrl,
    };
  }

  const ext = file.name.split('.').pop() || 'bin';
  const storagePath = `${workerId}/${docType}_${Date.now()}.${ext}`;
  const { error: uploadErr } = await supabase.storage
    .from('worker-documents')
    .upload(storagePath, file, { upsert: true });
  if (uploadErr) throw new Error(uploadErr.message);

  const { data, error: dbErr } = await supabase
    .from('worker_documents')
    .insert({
      worker_id: workerId,
      doc_type: docType,
      storage_path: storagePath,
      file_name: file.name,
      mime_type: file.type || 'application/octet-stream',
    })
    .select('*')
    .single();
  if (dbErr) throw new Error(dbErr.message);

  return data as WorkerDocument;
}

export async function getSignedDocumentUrl(doc: WorkerDocument): Promise<string> {
  if (doc.demo_data_url) return doc.demo_data_url;
  if (!isSupabaseConfigured || !supabase) {
    throw new Error('Belge önizlemesi demo verisinde bulunamadı.');
  }
  const { data, error } = await supabase.storage
    .from('worker-documents')
    .createSignedUrl(doc.storage_path, 60);
  if (error || !data?.signedUrl) {
    throw new Error('Güvenli belge bağlantısı oluşturulamadı.');
  }
  return data.signedUrl;
}

export async function deleteWorkerDocument(doc: WorkerDocument): Promise<void> {
  if (!isSupabaseConfigured || !supabase) return;

  const { error } = await supabase.from('worker_documents').delete().eq('id', doc.id);
  if (error) throw new Error(error.message);

  if (doc.storage_path && !doc.storage_path.startsWith('demo/')) {
    await supabase.storage.from('worker-documents').remove([doc.storage_path]);
  }
}
