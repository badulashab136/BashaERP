import { supabase } from './supabase';

/* Gapless, atomic document numbering — see the `numbering_series` table and
   `next_document_number` function. Returns null (letting the caller fall back
   to its own local scheme) when Supabase isn't configured or the call fails,
   so numbering never blocks saving. */
export async function nextDocumentNumber(companyId: string, docType: string, defaultPrefix = ''): Promise<string | null> {
  if (!supabase) return null;
  const { data, error } = await supabase.rpc('next_document_number', {
    p_company: companyId,
    p_doc_type: docType,
    p_default_prefix: defaultPrefix,
  });
  if (error) { console.error(`nextDocumentNumber(${docType}):`, error.message); return null; }
  return (data as string) ?? null;
}
