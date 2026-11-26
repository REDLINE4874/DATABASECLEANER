import { SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY } from './config.js';
import { loadScript } from '../scriptLoader.js';

const $ = id => document.getElementById(id);
const form = $('auth-form'), email = $('auth-email'), password = $('auth-password');
const submit = $('auth-submit'), message = $('auth-message');
const setMessage = text => { message.textContent = text; };
const setBusy = busy => { submit.disabled = busy; };
const hasValidSupabaseConfig = () => {
  const url = String(SUPABASE_URL ?? '').trim();
  const key = String(SUPABASE_PUBLISHABLE_KEY ?? '').trim();
  return !!url && !!key && !url.includes('*') && !key.includes('*') && !url.includes('tu-proyecto') && !key.includes('tu-clave');
};
const showApp = (session, demo = false) => {
  const authenticated = !demo && Boolean(session?.user);
  const authScreen = $('auth-screen');
  if (authScreen) authScreen.hidden = authenticated || demo;
  document.body.classList.toggle('auth-locked', !authenticated && !demo);
  $('auth-user').textContent = demo ? 'Modo demo' : (authenticated ? session.user.email : '');
  $('auth-logout').hidden = !authenticated;
};

if (!hasValidSupabaseConfig()) {
  showApp(null, true);
  if (form) form.hidden = true;
  setMessage('Sin credenciales de Supabase. Se inicia en modo demo local.');
} else {
  setBusy(true);
  loadScript('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2').then(() => {
    if (!window.supabase?.createClient) throw new Error('La biblioteca no está disponible.');
    const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, {
      auth: {
        // Mantiene la sesión durante la vida de esta pestaña; al cerrarla,
        // el navegador descarta sessionStorage. Supabase renueva el token
        // automáticamente mientras la pestaña permanezca abierta.
        storage: window.sessionStorage,
        persistSession: true,
        autoRefreshToken: true,
      },
    });

    const signIn = async () => {
      setBusy(true); setMessage('Iniciando sesión…');
      const { error } = await client.auth.signInWithPassword({ email: email.value.trim(), password: password.value });
      setBusy(false);
      if (error) setMessage(error.message);
    };

    form.onsubmit = event => { event.preventDefault(); signIn(); };
    $('auth-logout').onclick = async () => { await client.auth.signOut(); location.reload(); };
    client.auth.onAuthStateChange((_event, session) => showApp(session));
    client.auth.getSession().then(({ data }) => showApp(data.session));
    setBusy(false);
  }).catch(error => {
    setBusy(false);
    setMessage(`No se pudo cargar la biblioteca de autenticación: ${error.message || error}`);
  });
}
