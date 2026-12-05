import { useId, useRef, useState } from 'react';
import { Check, ExternalLink, ImagePlus, LoaderCircle, Shield, X } from 'lucide-react';
import catalog from '../server/team-logos.json';
import { TeamLogo, teamName } from './TeamIdentity.jsx';
import './team-dialog.css';

const leagues = Object.entries(catalog);
const clubs = new Map(leagues.flatMap(([league, entry]) => entry.teams.map((club) => [club.id, { ...club, league }])));
const noLogo = <Shield size={21} aria-hidden="true" />;

function LogoPicker({ league, setLeague, selected, onChoose, disabled }) {
  const panelId = useId();
  const fieldId = useId();
  const entry = Object.hasOwn(catalog, league) ? catalog[league] : undefined;

  return (
    <>
      <div className="roster-form__field">
        <label className="roster-form__label" htmlFor={fieldId}>Liga dos escudos</label>
        <select id={fieldId} value={league} onChange={(event) => setLeague(event.target.value)} aria-controls={entry ? panelId : undefined} disabled={disabled}>
          <option value="">Escolha uma liga</option>
          {leagues.map(([key]) => <option value={key} key={key}>{key}</option>)}
        </select>
      </div>
      {entry && (
        <>
          <ul className="team-dialog__clubs" id={panelId} aria-label={`Escudos da ${league}`}>
            {entry.teams.map((club) => (
              <li key={club.id}>
                <button className="team-dialog__club" aria-pressed={selected === club.id} type="button" title={club.name} disabled={disabled} onClick={() => onChoose(club)}>
                  <TeamLogo team={{ logoId: club.id }} className="team-dialog__club-logo" fallback={noLogo} loading="eager" />
                  <span>{club.name}</span>
                  {selected === club.id && <Check className="team-dialog__club-selected" size={13} aria-hidden="true" />}
                </button>
              </li>
            ))}
          </ul>
          <a className="team-dialog__source" href={entry.source} target="_blank" rel="noopener noreferrer">
            Temporada {entry.season} · LoL Esports <ExternalLink size={12} aria-hidden="true" />
          </a>
        </>
      )}
    </>
  );
}

export function TeamDialog({ existing, captains, captain, saving, onUpload, onSave, onClose }) {
  const [name, setName] = useState(() => existing ? teamName(existing, captain) : '');
  const [captainId, setCaptainId] = useState(existing?.captainId ?? '');
  const [logoId, setLogoId] = useState(existing?.logoId ?? '');
  const [logo, setLogo] = useState(existing?.logo ?? '');
  const [league, setLeague] = useState(() => clubs.get(existing?.logoId)?.league ?? '');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef(null);
  const captainFieldId = useId();
  const busy = saving || uploading;
  const selected = clubs.get(logoId);
  const hasLogo = Boolean(logoId || logo);

  function choose(club) {
    setLogoId(club.id);
    setLogo('');
    setName((previous) => previous.trim() ? previous : club.name.slice(0, 48));
    setError('');
  }

  function clearLogo() {
    setLogo('');
    setLogoId('');
  }

  async function upload(event) {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    setUploading(true);
    setError('');
    try {
      setLogo(await onUpload(file));
      setLogoId('');
    } catch (reason) {
      setError(reason?.message || 'Não foi possível carregar o logo.');
    } finally {
      setUploading(false);
    }
  }

  async function submit(event) {
    event.preventDefault();
    if (busy) return;
    if (!name.trim() || !captainId) {
      setError('Informe o nome do time e escolha o capitão.');
      return;
    }

    setError('');
    try {
      const identity = { captainId, name: name.trim() };
      const logoChanged = logoId !== (existing?.logoId ?? '') || logo !== (existing?.logo ?? '');
      await onSave(logoChanged ? { ...identity, logoId, logo } : identity);
    } catch (reason) {
      setError(reason?.message || 'Não foi possível salvar o time.');
    }
  }

  return (
    <form className="roster-form team-dialog__form" onSubmit={submit} aria-busy={busy || undefined}>
      <div className="team-dialog__fields">
        <label className="roster-form__field">
          <span className="roster-form__label">Nome do time</span>
          <input name="name" value={name} onChange={(event) => setName(event.target.value)} placeholder="Nome do time" maxLength={48} required disabled={busy} data-dialog-focus />
        </label>
        <div className="roster-form__field">
          <label className="roster-form__label" htmlFor={captainFieldId}>Capitão</label>
          {existing ? <input id={captainFieldId} value={captain?.nick ?? ''} readOnly /> : (
            <select id={captainFieldId} name="captainId" value={captainId} onChange={(event) => setCaptainId(event.target.value)} required disabled={busy}>
              <option value="" disabled>Escolha um jogador</option>
              {captains.map(({ id, nick, riotId }) => (
                <option value={id} key={id}>{riotId ? `${nick} · ${riotId}` : nick}</option>
              ))}
            </select>
          )}
        </div>
      </div>
      <fieldset className="team-dialog__logos" disabled={busy}>
        <legend>Escudo <small>Opcional</small></legend>
        <div className="team-dialog__preview">
          <TeamLogo team={{ logoId, logo }} className="team-dialog__preview-logo" fallback={noLogo} />
          <div className="team-dialog__preview-label"><strong>{selected?.name ?? (logo ? 'Logo personalizado' : hasLogo ? 'Escudo selecionado' : 'Sem escudo')}</strong></div>
          <div className="team-dialog__preview-actions">
            <input ref={fileInput} type="file" accept="image/png,image/jpeg,image/webp" onChange={upload} hidden />
            <button className="roster-button" type="button" onClick={() => fileInput.current.click()} disabled={busy}>
              {uploading ? <LoaderCircle size={16} className="roster-spinner" aria-hidden="true" /> : <ImagePlus size={16} aria-hidden="true" />} Enviar logo
            </button>
            {hasLogo && <button className="roster-icon-button" type="button" aria-label="Remover escudo" onClick={clearLogo} disabled={busy}><X size={16} aria-hidden="true" /></button>}
          </div>
        </div>
        <LogoPicker league={league} setLeague={setLeague} selected={logoId} onChoose={choose} disabled={busy} />
      </fieldset>
      {error && <p className="roster-form__error" role="alert">{error}</p>}
      <div className="roster-dialog__actions">
        <button className="roster-button" type="button" onClick={onClose} disabled={saving}>Cancelar</button>
        <button className="roster-button roster-button--primary" type="submit" disabled={busy || !captainId}>
          {saving ? 'Salvando…' : existing ? 'Salvar time' : 'Criar time'}
        </button>
      </div>
    </form>
  );
}
