import { supabase } from './supabase.js';

export const PRESETS = [
  { label: 'Paris, 1920s', prompt: 'Paris, 1920s, view of the Eiffel Tower', mood: 'golden' },
  { label: 'Cyberpunk Seoul', prompt: 'Cyberpunk Seoul, 2099, neon rain at night', mood: 'rain' },
  { label: 'Hanok Snow', prompt: 'Hanok courtyard during first snowfall', mood: 'snow' },
  { label: 'Lunar Base', prompt: 'Lunar base window overlooking Earth', mood: 'day' },
];

export const LIGHT_CHIPS = [
  { id: 'golden', label: 'Golden hour' },
  { id: 'day', label: 'Day' },
  { id: 'blue', label: 'Blue hour' },
  { id: 'night', label: 'Night' },
  { id: 'rain', label: 'Rain' },
  { id: 'snow', label: 'Snow' },
];

async function functionErrorReason(error) {
  try {
    const body = await error?.context?.json();
    return body?.error || '';
  } catch {
    return '';
  }
}

function friendlySceneError(reason) {
  if (reason === 'try another world') return "Can't build that world. Try another place.";
  if (reason === 'prompt too short') return 'Type a place and era first';
  if (reason === 'not in session' || reason === 'no session') return 'Rejoin the room to change the world.';
  return "Couldn't build that world. Try a preset.";
}

export async function requestScene({ sessionConn, prompt, mood = 'golden', byName = '' }) {
  const clean = String(prompt || '').trim();
  if (clean.length < 3) {
    throw new Error('Type at least 3 characters.');
  }

  await sessionConn.send('generating', { prompt: clean, by_name: byName });

  const { data, error } = await supabase.functions.invoke('generate-scene', {
    body: {
      prompt: clean,
      session_id: sessionConn.session.id,
      mood,
    },
  });

  if (error || !data?.scene_url) {
    await sessionConn.send('scene_error', { prompt: clean }).catch(() => {});
    const reason = data?.error || (await functionErrorReason(error));
    throw new Error(friendlySceneError(reason));
  }

  await sessionConn.send('scene', {
    scene_url: data.scene_url,
    grade: data.grade || 'none',
    prompt: clean,
  });

  return data;
}

export async function loadSceneImage(url) {
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = url;
  await img.decode();
  return img;
}
