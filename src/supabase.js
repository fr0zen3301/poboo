import { createClient } from '@supabase/supabase-js';

export const SUPABASE_URL =
  import.meta.env.VITE_SUPABASE_URL || 'https://ncueqrqsxjhqjqnrpsfi.supabase.co';

export const SUPABASE_ANON_KEY =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im5jdWVxcnFzeGpocWpxbnJwc2ZpIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTY4NzgzNjYsImV4cCI6MjExMjQ1NDM2Nn0.3UO-phEolGT80d8coxolraNTT0E6pNxTBIexV2jpdcc';

export const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);

let signInPromise = null;

export async function ensureSignedIn() {
  const {
    data: { session },
  } = await supabase.auth.getSession();
  if (session?.user) return session.user;
  if (!signInPromise) {
    signInPromise = supabase.auth
      .signInAnonymously()
      .then(({ data, error }) => {
        if (error) throw error;
        return data.user;
      })
      .finally(() => {
        signInPromise = null;
      });
  }
  return signInPromise;
}

export function publicStorageUrl(bucket, path) {
  if (!path) return null;
  if (/^https?:\/\//.test(path)) return path;
  return supabase.storage.from(bucket).getPublicUrl(path).data.publicUrl;
}
