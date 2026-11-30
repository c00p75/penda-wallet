import { supabase } from '@/src/lib/supabase';

export async function deleteAccount(): Promise<{ scheduledDeletionAt: string }> {
  const { data, error } = await supabase.functions.invoke('delete-account', { body: {} });
  if (error) throw error;
  return data as { scheduledDeletionAt: string };
}

export async function restoreAccount(): Promise<void> {
  const { error } = await supabase.functions.invoke('restore-account', { body: {} });
  if (error) throw error;
}
