import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MOODS: Record<string, string> = {
  golden: 'at golden hour, warm low sunlight',
  day: 'in soft daylight',
  blue: 'at blue hour just after sunset, lights coming on',
  night: 'at night, warm street lights',
  rain: 'in light rain, wet reflective ground',
  snow: 'during gentle snowfall, snow on the ground',
};

const yearOf = (s: string) => Number((s.match(/\b([12]\d{3})s?\b/) ?? [])[1]);

function isPast(text: string): boolean {
  const s = text.toLowerCase();
  return (
    yearOf(s) < 1980 ||
    /\b(vintage|retro|sepia|victorian|medieval|ancient|dynasty|joseon|edo)\b/.test(s) ||
    /\b([1-9]|1\d|20)(st|nd|rd|th) century\b/.test(s) ||
    /\b\d{1,4} ?(bc|bce|ad)\b/.test(s)
  );
}

function gradeFor(text: string, mood: string): string {
  const s = text.toLowerCase();
  if (/\b(noir|black and white|monochrome)\b/.test(s)) return 'noir';
  if (/\b(cyberpunk|neon|futuristic|sci-?fi)\b/.test(s)) return 'neon';
  if (isPast(s)) return 'vintage';
  if (/\b(snow\w*|winter|ice|icy|arctic|moon|lunar|mars|space)\b/.test(s)) return 'cold';
  if (yearOf(s) >= 2050) return 'neon';
  if (['snow', 'night', 'blue', 'rain'].includes(mood)) return 'cold';
  return 'warm';
}

function buildPrompt(text: string, mood: string): string {
  const style = isPast(text)
    ? 'Vintage film photograph, period-accurate details, subtle film grain'
    : 'Realistic photograph, 35mm film, natural colors';
  return (
    `${style}. ${text}, ${MOODS[mood] ?? MOODS.golden}. ` +
    'Seen at eye level from an empty open foreground (a terrace, plaza, street or path) where people could stand. ' +
    'The most recognizable landmark of the place is centered in the background. ' +
    'Shallow depth of field, background softly out of focus. ' +
    'Completely empty scene: no people, no crowds, no animals, no text, no signs, no logos. Wide landscape composition.'
  );
}

const BLOCK = ['nude', 'naked', 'gore', 'blood', 'nsfw', 'porn', 'violent', 'weapon'];
const URL_ = Deno.env.get('SUPABASE_URL')!;
const b64bytes = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

async function sha256hex(t: string): Promise<string> {
  const b = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t));
  return [...new Uint8Array(b)].map((x) => x.toString(16).padStart(2, '0')).join('');
}

async function generateImage(prompt: string): Promise<{ bytes: Uint8Array; type: string }> {
  const endpoint = Deno.env.get('IMAGE_API_URL');
  const secret = Deno.env.get('IMAGE_API_SECRET');
  if (!endpoint || !secret) {
    throw new Error('Image service not configured');
  }
  const r = await fetch(endpoint, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'x-app-secret': secret,
    },
    body: JSON.stringify({ prompt }),
  });
  if (!r.ok) {
    throw new Error(`image api ${r.status}: ${await r.text()}`);
  }
  const j = await r.json();
  if (!j?.b64_json) {
    throw new Error('image api returned no b64_json');
  }
  return { bytes: b64bytes(j.b64_json), type: 'image/jpeg' };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  const json = (b: unknown, s = 200) =>
    new Response(JSON.stringify(b), {
      status: s,
      headers: { ...cors, 'Content-Type': 'application/json' },
    });

  try {
    const asUser = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, {
      global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
    });
    const {
      data: { user },
    } = await asUser.auth.getUser();
    if (!user) return json({ error: 'unauthorized' }, 401);

    const { prompt, session_id, mood = 'golden' } = await req.json().catch(() => ({}));
    const clean = String(prompt ?? '').trim().replace(/\s+/g, ' ').slice(0, 200);
    if (clean.length < 3) return json({ error: 'prompt too short' }, 400);
    if (BLOCK.some((w) => clean.toLowerCase().includes(w))) {
      return json({ error: 'try another world' }, 400);
    }

    const admin = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
    const { data: s } = await admin
      .from('sessions')
      .select('id, host')
      .eq('id', session_id)
      .maybeSingle();
    if (!s) return json({ error: 'no session' }, 403);

    const { data: m } = await admin
      .from('members')
      .select('user_id')
      .eq('session_id', session_id)
      .eq('user_id', user.id)
      .maybeSingle();
    if (!m && s.host !== user.id) return json({ error: 'not in session' }, 403);

    const safeMood = MOODS[mood] ? mood : 'golden';
    const hash = await sha256hex(clean.toLowerCase() + '|' + safeMood);
    const path = `${hash}.jpg`;
    const scene_url = admin.storage.from('scenes').getPublicUrl(path).data.publicUrl;

    let cached = false;
    try {
      cached = (await fetch(scene_url, { method: 'HEAD' })).ok;
    } catch {
      cached = false;
    }

    if (!cached) {
      const { bytes, type } = await generateImage(buildPrompt(clean, safeMood));
      const up = await admin.storage
        .from('scenes')
        .upload(path, bytes, { contentType: type, upsert: true });
      if (up.error) return json({ error: 'storage failed' }, 500);
    }

    const grade = gradeFor(clean, safeMood);
    await admin
      .from('sessions')
      .update({ prompt: clean, scene_path: path, grade })
      .eq('id', session_id);

    return json({ scene_url, grade, cached });
  } catch (e) {
    console.error(e);
    return json({ error: 'generation failed' }, 502);
  }
});
