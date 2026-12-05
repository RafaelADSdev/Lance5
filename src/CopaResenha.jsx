import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ArrowRight, CalendarDays, Check, LockKeyhole } from 'lucide-react';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/barlow-condensed/latin-800.css';
import '@fontsource/manrope/latin-600.css';
import '@fontsource/manrope/latin-800.css';
import './styles.css';
import { STARTING_BALANCE } from '../server/auction-rules.mjs';
import { CopaResenhaInscricoes } from './CopaResenhaInscricoes.jsx';
import { LaneSelect } from './lanes.jsx';
import { request } from './room.js';
import './copa-resenha.css';

const endpoint = '/api/resenha/inscricoes';
const weekdays = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];
const inviteHint = 'Abra o link de convite completo que você recebeu.';

function accessLink() {
  const params = new URLSearchParams(window.location.hash.slice(1));
  const organizer = params.has('inscricoes');
  const token = params.get(organizer ? 'inscricoes' : 'convite');
  return { organizer, token: /^[\w-]{43}$/.test(token) ? token : '' };
}

function Availability({ calendar, days, onToggle }) {
  const firstWeekday = new Date(Date.UTC(calendar.year, 11, 1)).getUTCDay();
  return (
    <section className="copa-resenha__section" aria-labelledby="availability-heading">
      <h2 id="availability-heading">Disponibilidade</h2>
      <p>Marque todos os dias em que você pode jogar. Se não puder em nenhum, deixe em branco.</p>
      <p className="copa-resenha__month"><CalendarDays size={17} aria-hidden="true" /> Dezembro de {calendar.year}</p>
      <div className="copa-resenha__calendar">
        {weekdays.map((day) => <span className="copa-resenha__weekday" key={day} aria-hidden="true">{day}</span>)}
        {Array.from({ length: firstWeekday }, (_, index) => <span key={`empty-${index}`} aria-hidden="true" />)}
        {Array.from({ length: 31 }, (_, index) => {
          const day = index + 1;
          const blocked = calendar.blockedDays.includes(day);
          const selected = days.includes(day);
          return (
            <button key={day} type="button" className="copa-resenha__day" disabled={blocked}
              aria-label={`${day} de dezembro`} aria-pressed={blocked ? undefined : selected} onClick={() => onToggle(day)}>
              {day}{selected && <Check size={12} aria-hidden="true" />}
            </button>
          );
        })}
      </div>
      <div className="copa-resenha__calendar-note">
        <ul className="copa-resenha__legend" aria-label="Legenda do calendário">
          <li>Não marcado</li>
          <li>Marcado</li>
          <li>Bloqueado</li>
        </ul>
        <p role="status">{days.length} {days.length === 1 ? 'dia marcado' : 'dias marcados'}</p>
      </div>
    </section>
  );
}

function Registration({ token, calendar }) {
  const [lane, setLane] = useState('');
  const [days, setDays] = useState([]);
  const [status, setStatus] = useState('ready');
  const [error, setError] = useState('');
  const success = useRef(null);
  const sending = status === 'sending';

  useEffect(() => {
    if (status === 'sent') success.current?.focus();
  }, [status]);

  function toggleDay(day) {
    setDays((current) => current.includes(day) ? current.filter((value) => value !== day) : [...current, day]);
  }

  async function submit(event) {
    event.preventDefault();
    if (sending) return;
    const form = new FormData(event.currentTarget);
    setStatus('sending');
    setError('');
    try {
      await request(endpoint, {
        token,
        body: {
          nick: form.get('nick'),
          riotId: form.get('riotId'),
          lane: form.get('lane'),
          days,
          playsForMoney: form.has('playsForMoney'),
          captainInterest: form.has('captainInterest'),
        },
      });
      setStatus('sent');
    } catch (reason) {
      setError(reason.status && reason.status < 500 ? reason.message : 'Não foi possível enviar a inscrição. Tente novamente.');
      setStatus('ready');
    }
  }

  if (status === 'sent') {
    return (
      <section className="panel copa-resenha__notice">
        <Check size={24} aria-hidden="true" />
        <h2 ref={success} tabIndex={-1}>Inscrição confirmada!</h2>
        <p>Sua disponibilidade e suas respostas foram registradas.</p>
      </section>
    );
  }

  return (
    <form className="panel copa-resenha__form" method="post" onSubmit={submit} aria-labelledby="registration-heading" aria-busy={sending}>
      <fieldset className="copa-resenha__fields" disabled={sending}>
        <section className="copa-resenha__section">
          <h2 id="registration-heading">Inscrição de jogador</h2>
          <div className="copa-resenha__details">
            <label className="field">
              Nick
              <input name="nick" placeholder="Nick no jogo" autoComplete="nickname" maxLength={32} required />
            </label>
            <label className="field">
              Riot ID
              <input name="riotId" placeholder="Nome#TAG" autoCapitalize="none" spellCheck={false} maxLength={49}
                pattern="[^#]+#[^#]+" title="Use o formato Nome#TAG" required />
            </label>
            <label className="field">
              Lane principal
              <LaneSelect value={lane} onChange={(event) => setLane(event.target.value)} placeholder="Selecione" />
            </label>
          </div>
        </section>
        <Availability calendar={calendar} days={days} onToggle={toggleDay} />
        <section className="copa-resenha__section" aria-labelledby="preferences-heading">
          <h2 id="preferences-heading">Preferências</h2>
          <label className="copa-resenha__choice">
            <input type="checkbox" name="playsForMoney" />
            <span>Você quer que o camp seja valendo dinheiro? <small>(10 reais para cada player)</small></span>
          </label>
          <label className="copa-resenha__choice">
            <input type="checkbox" name="captainInterest" />
            <span>Você tem interesse em ser um capitão?</span>
          </label>
        </section>
      </fieldset>
      {error && <p className="form-error" role="alert">{error}</p>}
      <button className="button primary copa-resenha__submit" type="submit" disabled={sending}>
        {sending ? 'Enviando inscrição…' : 'Enviar inscrição'} <ArrowRight size={17} aria-hidden="true" />
      </button>
    </form>
  );
}

function Invitation({ token }) {
  const [result, setResult] = useState(null);
  const calendar = result?.calendar;

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    request(endpoint, { token, signal: controller.signal }).then(({ data }) => {
      setResult({ calendar: data });
    }).catch((error) => {
      if (!controller.signal.aborted) {
        setResult({ error: error.status === 404 ? inviteHint : 'Não foi possível validar o convite. Recarregue a página para tentar novamente.' });
      }
    });
    return () => controller.abort();
  }, [token]);

  useEffect(() => {
    document.title = calendar ? 'Copa Resenha' : 'Convite';
  }, [calendar]);

  if (!calendar) {
    return (
      <main className="copa-resenha">
        <div className="panel copa-resenha__notice" role="status">
          <LockKeyhole size={24} aria-hidden="true" />
          <h1>Convite de inscrição</h1>
          <p>{token ? result?.error ?? 'Validando convite…' : inviteHint}</p>
        </div>
      </main>
    );
  }

  return (
    <main className="copa-resenha">
      <header className="copa-resenha__hero">
        <h1>Copa <em>Resenha</em></h1>
        <p>Campeonato da resenha entre os amigões, vamos jogar no sistema de draft de compra com 4 capitães, você foi selecionado! Realize a sua inscrição abaixo e diga quais dias você tem disponibilidade.</p>
        <p><strong>{STARTING_BALANCE} moedas por capitão no draft.</strong></p>
      </header>
      <Registration token={token} calendar={calendar} />
    </main>
  );
}

function CopaResenha() {
  const [{ organizer, token }, setLink] = useState(accessLink);
  useEffect(() => {
    const update = () => setLink(accessLink());
    window.addEventListener('hashchange', update);
    return () => window.removeEventListener('hashchange', update);
  }, []);

  return organizer ? <CopaResenhaInscricoes key={token} token={token} /> : <Invitation key={token} token={token} />;
}

createRoot(document.getElementById('root')).render(<CopaResenha />);
