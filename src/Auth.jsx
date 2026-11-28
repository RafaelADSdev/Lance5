import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { ArrowRight, CircleAlert, Eye, EyeOff, Link2, LoaderCircle, LockKeyhole, Mail, MailCheck, Swords } from 'lucide-react';
import './auth.css';

const AuthContext = createContext(null);
const minPasswordLength = 8;
const inviteExpiry = 24 * 60 * 60 * 1000;
const roomIdFromPath = () => /^\/sala\/([0-9a-hjkmnp-tv-z]{8})\/?$/i.exec(window.location.pathname)?.[1].toUpperCase();
const roomInviteKey = (roomId, accountId) => `resenha:invite:${roomId}:${accountId}`;
const pendingInviteKey = (roomId) => 'resenha:auth-invite:' + roomId;

function savePendingInvite(email) {
  const roomId = roomIdFromPath();
  if (!roomId) return null;
  const key = pendingInviteKey(roomId);

  try {
    const token = new URLSearchParams(window.location.hash.slice(1)).get('convite');
    if (!token || !/^[\w-]{43}$/.test(token)) return null;
    localStorage.setItem(key, JSON.stringify({ token, email: email.toLowerCase(), expiresAt: Date.now() + inviteExpiry }));
    return key;
  } catch {
    return null;
  }
}

function removePendingInvite(key) {
  if (!key) return;
  try { localStorage.removeItem(key); } catch { /* The room can still be opened from its original invite. */ }
}

function restorePendingInvite(roomId, user) {
  if (!roomId || !user?.email || !user.id) return;
  const key = pendingInviteKey(roomId);

  try {
    const invite = JSON.parse(localStorage.getItem(key) ?? 'null');
    if (!invite) return;
    if (invite.expiresAt > Date.now() && invite.email === user.email.toLowerCase() && typeof invite.token === 'string' && /^[\w-]{43}$/.test(invite.token)) {
      sessionStorage.setItem(roomInviteKey(roomId, user.id), invite.token);
      removePendingInvite(key);
    } else if (invite.expiresAt <= Date.now()) {
      removePendingInvite(key);
    }
  } catch {
    removePendingInvite(key);
  }
}

const authErrors = {
  invalid_credentials: 'E-mail ou senha incorretos.',
  email_not_confirmed: 'Confirme seu e-mail antes de entrar. Procure o link de confirmação na caixa de entrada.',
  email_address_invalid: 'Informe um endereço de e-mail válido.',
  user_already_exists: 'Já existe uma conta com esse e-mail. Entre com sua senha.',
  weak_password: 'Escolha uma senha mais forte e tente novamente.',
  over_email_send_rate_limit: 'Aguarde alguns minutos antes de solicitar outro e-mail.',
  over_request_rate_limit: 'Muitas tentativas em sequência. Aguarde um pouco e tente novamente.',
  signup_disabled: 'A criação de contas está temporariamente indisponível.',
  email_provider_disabled: 'A autenticação por e-mail está temporariamente indisponível.',
  otp_expired: 'O link de confirmação expirou. Solicite um novo cadastro com o mesmo e-mail.',
};

function authError(error, fallback) {
  return new Error(authErrors[error?.code] ?? (error?.status === 429 ? authErrors.over_request_rate_limit : fallback));
}

function redirectDetails() {
  const url = new URL(window.location.href);
  const hash = new URLSearchParams(url.hash.slice(1));
  const errorCode = hash.get('error_code') ?? url.searchParams.get('error_code');
  const hasGrant = hash.has('access_token') && hash.has('refresh_token');

  if (errorCode) {
    for (const key of ['error', 'error_code', 'error_description']) {
      hash.delete(key);
      url.searchParams.delete(key);
    }
    url.hash = hash.toString();
    window.history.replaceState(window.history.state, '', url.href);
  }

  return {
    callbackRoom: hasGrant ? roomIdFromPath() : null,
    error: errorCode ? authErrors[errorCode] ?? 'O link de confirmação está indisponível. Tente entrar com e-mail e senha.' : '',
  };
}

async function loadConfig(signal) {
  const timeout = AbortSignal.timeout(10_000);
  const response = await fetch('/api/auth/config', { signal: AbortSignal.any([signal, timeout]), cache: 'no-store' });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || typeof data.enabled !== 'boolean') throw new Error('O serviço de login está indisponível.');
  return data;
}

export function AuthProvider({ children }) {
  const [state, setState] = useState({ status: 'loading', required: false, enabled: false, session: null, error: '' });
  const [attempt, setAttempt] = useState(0);
  const activeClient = useRef(null);

  useEffect(() => {
    const controller = new AbortController();
    let client;
    let subscription;

    async function initialize() {
      try {
        const config = await loadConfig(controller.signal);
        if (controller.signal.aborted) return;
        const required = config.required === true;

        if (!config.enabled || !config.url || !config.publishableKey) {
          const status = config.enabled || required ? 'unconfigured' : 'disabled';
          setState({ status, required, enabled: config.enabled, session: null, error: '' });
          return;
        }

        const { createClient } = await import('@supabase/supabase-js');
        if (controller.signal.aborted) return;
        const redirect = redirectDetails();
        client = createClient(config.url, config.publishableKey, { auth: {
          persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit',
        } });
        activeClient.current = client;
        subscription = client.auth.onAuthStateChange((_, session) => {
          if (controller.signal.aborted) return;
          if (session) restorePendingInvite(redirect.callbackRoom, session.user);
          setState({ status: session ? 'signedIn' : 'signedOut', required, enabled: true, session, error: session ? '' : redirect.error });
        }).data.subscription;
      } catch {
        if (!controller.signal.aborted) setState({ status: 'unconfigured', required: true, enabled: false, session: null, error: 'O serviço de login está indisponível. Tente novamente.' });
      }
    }

    void initialize();
    return () => {
      controller.abort();
      subscription?.unsubscribe();
      if (activeClient.current === client) activeClient.current = null;
      if (client) void client.auth.stopAutoRefresh().catch(() => {});
    };
  }, [attempt]);

  function clientAuth() {
    if (!activeClient.current) throw new Error('A conexão com o login ainda está indisponível.');
    return activeClient.current.auth;
  }

  async function signIn({ email, password }) {
    const { data, error } = await clientAuth().signInWithPassword({ email: email.trim(), password });
    if (error || !data.session) throw authError(error, 'Não foi possível entrar agora. Tente novamente.');
    return data;
  }

  async function signUp({ email, password }) {
    if (password.length < minPasswordLength) throw new Error(`Use uma senha com pelo menos ${minPasswordLength} caracteres.`);
    const normalized = email.trim();
    const pendingInvite = savePendingInvite(normalized);
    const returnUrl = new URL(window.location.origin);
    returnUrl.pathname = window.location.pathname;

    try {
      const { data, error } = await clientAuth().signUp({ email: normalized, password, options: { emailRedirectTo: returnUrl.href } });
      if (error) throw authError(error, 'Não foi possível criar a conta agora. Tente novamente.');
      if (data.session) removePendingInvite(pendingInvite);
      return data;
    } catch (error) {
      removePendingInvite(pendingInvite);
      throw error;
    }
  }

  async function signOut() {
    const { error } = await clientAuth().signOut({ scope: 'local' });
    if (error) throw authError(error, 'Não foi possível sair agora. Tente novamente.');
  }

  function retry() {
    setState((previous) => ({ ...previous, status: 'loading', error: '' }));
    setAttempt((count) => count + 1);
  }

  return <AuthContext.Provider value={{ ...state, user: state.session?.user ?? null, signIn, signUp, signOut, retry }}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const auth = useContext(AuthContext);
  if (!auth) throw new Error('A autenticação precisa estar dentro de AuthProvider.');
  return auth;
}

function AuthForm({ auth, invitePending }) {
  const [creating, setCreating] = useState(false);
  const [visible, setVisible] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState(auth.error);
  const [confirmEmail, setConfirmEmail] = useState('');
  const [busy, setBusy] = useState(false);

  function switchMode() {
    setCreating((current) => !current);
    setPassword('');
    setVisible(false);
    setError('');
    setConfirmEmail('');
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError('');
    setConfirmEmail('');

    try {
      if (creating) {
        const result = await auth.signUp({ email, password });
        if (!result.session) {
          setConfirmEmail(email.trim());
          setCreating(false);
          setPassword('');
          setVisible(false);
        }
      } else {
        await auth.signIn({ email, password });
      }
    } catch (reason) {
      setError(reason.message || 'O acesso está indisponível no momento. Tente novamente.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <div className="auth-intro">
        {invitePending && <p className="auth-room"><Link2 size={15} aria-hidden="true" /> Convite de sala</p>}
        <h1>{creating ? <>Crie sua <em>conta</em></> : <>Entre na <em>resenha</em></>}</h1>
        <p>{creating ? 'Cadastre seu e-mail e sua senha para participar do draft.' : invitePending ? 'Entre na sua conta para abrir a sala do convite.' : 'Entre na sua conta para acessar o leilão.'}</p>
      </div>
      <form className="auth-form" onSubmit={submit}>
        <label className="auth-field">
          <span>E-mail</span>
          <span className="auth-input"><Mail size={17} aria-hidden="true" /><input name="email" type="email" autoComplete="email" placeholder="voce@exemplo.com" value={email} onChange={(event) => setEmail(event.target.value)} autoCapitalize="none" spellCheck={false} required disabled={busy} /></span>
        </label>
        <div className="auth-field">
          <label htmlFor="auth-password">Senha</label>
          <div className="auth-input auth-password"><LockKeyhole size={17} aria-hidden="true" /><input id="auth-password" name="password" type={visible ? 'text' : 'password'} autoComplete={creating ? 'new-password' : 'current-password'} placeholder={creating ? `Pelo menos ${minPasswordLength} caracteres` : 'Sua senha'} value={password} onChange={(event) => setPassword(event.target.value)} minLength={creating ? minPasswordLength : undefined} required disabled={busy} />
            <button type="button" className="auth-password-toggle" onClick={() => setVisible((current) => !current)} aria-label={visible ? 'Ocultar senha' : 'Mostrar senha'} disabled={busy}>
              {visible ? <EyeOff size={17} aria-hidden="true" /> : <Eye size={17} aria-hidden="true" />}
            </button>
          </div>
        </div>
        {error && <p className="auth-alert auth-alert--error" role="alert"><CircleAlert size={17} aria-hidden="true" /> <span>{error}</span></p>}
        {confirmEmail && <p className="auth-alert" role="status"><MailCheck size={17} aria-hidden="true" /> <span>Confira a caixa de entrada de <strong>{confirmEmail}</strong> para confirmar o cadastro. Depois, continue nesta aba.</span></p>}
        <button className="auth-submit" type="submit" disabled={busy}>
          {busy ? (creating ? 'Criando conta…' : 'Entrando…') : (creating ? 'Criar conta' : 'Entrar')}
          {busy ? <LoaderCircle size={17} className="auth-spinner" aria-hidden="true" /> : <ArrowRight size={17} aria-hidden="true" />}
        </button>
      </form>
      <p className="auth-switch">{creating ? 'Já tem conta?' : 'Primeira vez aqui?'} <button type="button" onClick={switchMode} disabled={busy}>{creating ? 'Entrar' : 'Criar conta'}</button></p>
    </>
  );
}

export function AuthScreen({ auth, invitePending = Boolean(roomIdFromPath()), onBack }) {
  const loading = auth.status === 'loading';
  const unavailable = auth.status === 'unconfigured';

  return (
    <div className="auth-shell">
      <div className="auth-panel">
        <header className="auth-brand">
          <span className="brand-mark"><Swords size={23} strokeWidth={2.5} aria-hidden="true" /></span>
          <span className="brand-type">RESENHA <em>DRAFT</em><small>LEAGUE OF LEGENDS</small></span>
        </header>
        <main className="auth-main">
          {loading || unavailable ? (
            <div className="auth-intro auth-status">
              {loading ? <LoaderCircle size={25} className="auth-spinner" aria-hidden="true" /> : <CircleAlert size={25} aria-hidden="true" />}
              <h1>{loading ? 'Carregando o acesso' : 'Acesso indisponível'}</h1>
              {loading ? <p role="status">Conectando à sala…</p> : <>
                <p role="alert">{auth.error || 'O serviço de login está indisponível no momento.'}</p>
                <button className="auth-submit" type="button" onClick={auth.retry}>Tentar novamente <ArrowRight size={17} aria-hidden="true" /></button>
              </>}
            </div>
          ) : <AuthForm auth={auth} invitePending={invitePending} />}
        </main>
        <footer className="auth-footer">
          {onBack && <button type="button" className="auth-back" onClick={() => onBack()}>Voltar para salas por código</button>}
          <span>Projeto da comunidade, sem afiliação à Riot Games.</span>
        </footer>
      </div>
      <div className="auth-visual" aria-hidden="true"><img src="/resenha-stage.webp" alt="" /></div>
    </div>
  );
}
