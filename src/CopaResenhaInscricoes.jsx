import { useEffect, useState } from 'react';
import { ClipboardList, LockKeyhole, RefreshCw, Users } from 'lucide-react';
import { LaneIcon, lanes } from './lanes.jsx';
import { request } from './room.js';
import './copa-resenha-inscricoes.css';

const endpoint = '/api/resenha/admin/inscricoes';
const dateTime = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo',
});

function RegistrationRow({ registration }) {
  const { nick, riotId, lane, days, playsForMoney, captainInterest, submittedAt } = registration;
  const submitted = new Date(submittedAt);
  return (
    <li>
      <article className="copa-inscricoes__entry">
        <header className="copa-inscricoes__player">
          <h3>{nick}</h3>
          <p>{riotId}</p>
          <p className="copa-inscricoes__lane"><LaneIcon lane={lane} /> {lanes[lane]}</p>
        </header>
        <dl className="copa-inscricoes__answers">
          <div>
            <dt>Dias em dezembro</dt>
            <dd className="copa-inscricoes__days">
              {days.length ? days.map((day) => <span key={day}>{day}</span>) : 'Nenhum dia marcado'}
            </dd>
          </div>
          <div>
            <dt>Valendo R$ 10</dt>
            <dd>{playsForMoney ? 'Sim' : 'Não'}</dd>
          </div>
          <div>
            <dt>Quer ser capitão</dt>
            <dd>{captainInterest ? 'Sim' : 'Não'}</dd>
          </div>
        </dl>
        {Number.isFinite(submitted.getTime()) && (
          <p className="copa-inscricoes__time">Enviado em <time dateTime={submittedAt}>{dateTime.format(submitted)}</time></p>
        )}
      </article>
    </li>
  );
}

export function CopaResenhaInscricoes({ token }) {
  const [result, setResult] = useState({ loading: Boolean(token) });
  const [refreshCount, setRefreshCount] = useState(0);
  const [selectedLane, setSelectedLane] = useState('');
  const { registrations, loading, denied, error } = result;
  const visibleRegistrations = selectedLane
    ? registrations?.filter((registration) => registration.lane === selectedLane)
    : registrations;

  useEffect(() => {
    if (!token) return;
    const controller = new AbortController();
    request(endpoint, { token, signal: controller.signal }).then(({ data }) => {
      if (!controller.signal.aborted) setResult({ registrations: data.registrations });
    }).catch((reason) => {
      if (!controller.signal.aborted) {
        setResult({ denied: reason.status === 404, error: 'Não foi possível carregar as inscrições. Tente atualizar.' });
      }
    });
    return () => controller.abort();
  }, [token, refreshCount]);

  useEffect(() => {
    document.title = registrations ? 'Inscrições • Copa Resenha' : 'Convite';
  }, [registrations]);

  function refresh() {
    setResult((previous) => ({ ...previous, loading: true, error: '' }));
    setRefreshCount((count) => count + 1);
  }

  if (!token || denied) {
    return (
      <main className="copa-resenha">
        <div className="panel copa-resenha__notice" role="status">
          <LockKeyhole size={24} aria-hidden="true" />
          <h1>Acesso da organização</h1>
          <p>Abra o link privado da organização.</p>
        </div>
      </main>
    );
  }

  return (
    <main className="page-shell copa-inscricoes">
      <header className="page-heading">
        <div>
          <p className="room-label"><ClipboardList size={16} aria-hidden="true" /> Copa Resenha</p>
          <h1>Inscrições</h1>
          <p className="page-description">Veja a disponibilidade e as respostas dos jogadores.</p>
        </div>
        <button className="button secondary" type="button" disabled={loading} onClick={refresh}>
          <RefreshCw size={16} aria-hidden="true" /> {loading ? 'Atualizando…' : 'Atualizar'}
        </button>
      </header>
      <section className="panel" aria-labelledby="players-heading" aria-busy={loading}>
        <div className="panel-head copa-inscricoes__panel-head">
          <div className="section-name">
            <span className="section-icon"><Users size={17} aria-hidden="true" /></span>
            <h2 id="players-heading">Jogadores inscritos</h2>
          </div>
          {registrations && (
            <div className="copa-inscricoes__controls">
              <label className="copa-inscricoes__filter">
                Lane
                <select value={selectedLane} onChange={(event) => setSelectedLane(event.target.value)}>
                  <option value="">Todas</option>
                  {Object.entries(lanes).map(([lane, label]) => <option key={lane} value={lane}>{label}</option>)}
                </select>
              </label>
              <span className="tally" role="status">
                {selectedLane && `${visibleRegistrations.length} de `}
                {registrations.length} {registrations.length === 1 ? 'inscrição' : 'inscrições'}
              </span>
            </div>
          )}
        </div>
        {error && <p className="copa-inscricoes__message form-error" role="alert">{error}</p>}
        {loading && !registrations && <p className="copa-inscricoes__message" role="status">Carregando inscrições…</p>}
        {registrations?.length === 0 && <p className="copa-inscricoes__message">Ainda não há inscrições confirmadas.</p>}
        {registrations?.length > 0 && visibleRegistrations.length === 0 && (
          <p className="copa-inscricoes__message">Nenhuma inscrição para esta lane.</p>
        )}
        {visibleRegistrations?.length > 0 && (
          <ul className="copa-inscricoes__list">
            {visibleRegistrations.map((registration) => <RegistrationRow key={registration.riotId} registration={registration} />)}
          </ul>
        )}
      </section>
    </main>
  );
}
