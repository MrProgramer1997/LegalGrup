import { createClient } from '@supabase/supabase-js';

// Public client configuration. All authorization is enforced by the Edge Function.
const SUPABASE_URL = 'https://poglvhekjskkoumstcli.supabase.co';
const PUBLISHABLE_KEY = 'sb_publishable_mLrFIBDkb9acWXoCaWj01A_-WzVlEDW';
const publicActions = new Set(['health', 'invite_info', 'client_generate', 'setup', 'setup_check']);
const client = createClient(SUPABASE_URL, PUBLISHABLE_KEY, {
  auth: {
    storage: window.sessionStorage,
    storageKey: 'legalgrup.auth',
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
});

function requestError(message, status) {
  const error = new Error(message);
  error.status = status;
  return error;
}

export async function getSession() {
  const { data, error } = await client.auth.getSession();
  if (error) throw requestError('No fue posible recuperar la sesión. Vuelve a ingresar.', 401);
  return data.session;
}

export async function signIn(email, password) {
  const { data, error } = await client.auth.signInWithPassword({ email: email.trim(), password });
  if (error) {
    const message = error.status === 429
      ? 'Demasiados intentos. Espera unos minutos antes de volver a ingresar.'
      : 'No fue posible ingresar. Revisa tu correo y contraseña.';
    throw requestError(message, error.status || 401);
  }
  return data.session;
}

export async function signOut() {
  const { error } = await client.auth.signOut({ scope: 'local' });
  if (error) throw requestError('No fue posible cerrar la sesión. Inténtalo nuevamente.', error.status || 500);
}

export async function updatePassword(password) {
  if (typeof password !== 'string' || password.length < 12) {
    throw requestError('La contraseña debe tener al menos 12 caracteres.', 400);
  }
  const { error } = await client.auth.updateUser({ password });
  if (error) throw requestError('No fue posible cambiar la contraseña. Ingresa nuevamente e inténtalo otra vez.', error.status || 400);
  return { ok: true };
}

export async function api(action, payload = {}) {
  const isPublic = publicActions.has(action);
  const session = isPublic ? null : await getSession();
  if (!isPublic && !session) throw requestError('Tu sesión terminó. Vuelve a ingresar.', 401);

  async function send(accessToken) {
    let response;
    try {
      response = await fetch(`${SUPABASE_URL}/functions/v1/legalgrup-api`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          apikey: PUBLISHABLE_KEY,
          ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
        },
        body: JSON.stringify({ ...payload, action }),
        cache: 'no-store',
        credentials: 'omit',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(45000),
      });
    } catch (error) {
      throw requestError(error.name === 'TimeoutError'
        ? 'La respuesta está tardando. Puedes reintentar la misma solicitud sin crear un duplicado.'
        : 'No hay conexión con el servicio. Revisa tu conexión e inténtalo nuevamente.', 0);
    }
    let data;
    try { data = await response.json(); }
    catch { throw requestError('El servicio devolvió una respuesta inesperada. Inténtalo nuevamente.', response.status); }
    if (!response.ok) throw requestError(data.error || 'No fue posible completar la operación.', response.status);
    return data;
  }

  try { return await send(session?.access_token); }
  catch (error) {
    if (error.status !== 401 || isPublic) throw error;
    const refreshed = await client.auth.refreshSession();
    if (refreshed.error || !refreshed.data.session) throw requestError('Tu sesión terminó. Vuelve a ingresar.', 401);
    return send(refreshed.data.session.access_token);
  }
}
