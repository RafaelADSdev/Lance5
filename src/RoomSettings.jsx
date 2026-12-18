import { useState } from 'react';
import { Coins, Minus, Plus, Settings2, Swords, Trophy, Users } from 'lucide-react';
import {
  BALANCE, BEST_OF, DEFAULT_FORMAT, FINALS, PRESETS, STRUCTURES, TEAM_COUNT, finalsOptions, formatSummary, minimumTeams,
  normalizeFormat, presetOf, startingBalanceOf, teamCountOf, tournamentFormatOf,
} from '../server/tournament-format.mjs';
import './room-settings.css';

export function defaultRoomSettings() {
  return { teamCount: TEAM_COUNT.default, startingBalance: startingBalanceOf(null), tournament: DEFAULT_FORMAT };
}

export function roomSettings(room) {
  return { teamCount: teamCountOf(room), startingBalance: startingBalanceOf(room), tournament: tournamentFormatOf(room) };
}

function Segmented({ label, value, options, onChange, disabled, name }) {
  return (
    <fieldset className="settings-segmented" disabled={disabled}>
      <legend>{label}</legend>
      <div role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <label key={String(option.value)} className={option.disabled ? 'is-disabled' : undefined} title={option.title}>
            <input type="radio" name={name} value={String(option.value)} checked={value === option.value} disabled={option.disabled}
              onChange={() => onChange(option.value)} />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function TeamCount({ value, onChange, disabled, minimum }) {
  const floor = Math.max(TEAM_COUNT.min, minimum ?? TEAM_COUNT.min);
  const set = (next) => onChange(Math.min(TEAM_COUNT.max, Math.max(floor, next)));
  return (
    <div className="settings-field">
      <span className="settings-field__label"><Users size={15} aria-hidden="true" /> Número de times</span>
      <div className="settings-stepper">
        <button type="button" aria-label="Menos um time" disabled={disabled || value <= floor} onClick={() => set(value - 1)}><Minus size={16} aria-hidden="true" /></button>
        <output aria-live="polite"><strong>{value}</strong> times</output>
        <button type="button" aria-label="Mais um time" disabled={disabled || value >= TEAM_COUNT.max} onClick={() => set(value + 1)}><Plus size={16} aria-hidden="true" /></button>
      </div>
      <small className="settings-field__hint">{value} capitães · {value * 4} vagas no leilão · {value * 5} jogadores no total</small>
    </div>
  );
}

function Coins_({ value, onChange, disabled }) {
  const custom = !BALANCE.presets.includes(value);
  const [draft, setDraft] = useState(custom ? String(value) : '');
  return (
    <div className="settings-field">
      <span className="settings-field__label"><Coins size={15} aria-hidden="true" /> Moedas por capitão</span>
      <div className="settings-coins" role="group" aria-label="Moedas por capitão">
        {BALANCE.presets.map((amount) => (
          <button key={amount} type="button" aria-pressed={value === amount} disabled={disabled} onClick={() => { setDraft(''); onChange(amount); }}>{amount}</button>
        ))}
        <input type="number" inputMode="numeric" min={BALANCE.min} max={BALANCE.max} placeholder="Outro" aria-label="Outro valor de moedas"
          className={custom ? 'is-active' : undefined} value={draft} disabled={disabled}
          onChange={(event) => {
            setDraft(event.target.value);
            const amount = Number.parseInt(event.target.value, 10);
            if (Number.isInteger(amount) && amount >= BALANCE.min && amount <= BALANCE.max) onChange(amount);
          }} />
      </div>
      <small className="settings-field__hint">Cada lance mínimo é 1 moeda. Com mais moedas, os lances ficam mais disputados.</small>
    </div>
  );
}

function FormatPicker({ value, onChange, disabled, teamCount }) {
  const format = normalizeFormat(value) ?? DEFAULT_FORMAT;
  const current = presetOf(format);
  const [custom, setCustom] = useState(current === 'custom');
  const update = (patch) => onChange(normalizeFormat({ ...format, ...patch, bestOf: { ...format.bestOf, ...patch.bestOf } }));
  const tooFew = (candidate) => teamCount && minimumTeams(candidate) > teamCount;
  const { structure, finals } = format;
  const hasPlayoffs = structure === 'knockout' || ['semis', 'quarters', 'triangular'].includes(finals);
  const hasFinal = structure !== 'league' || ['final', 'semis', 'quarters'].includes(finals);

  return (
    <div className="settings-field settings-format">
      <span className="settings-field__label"><Trophy size={15} aria-hidden="true" /> Formato do campeonato</span>
      <div className="settings-presets" role="radiogroup" aria-label="Formato do campeonato">
        {PRESETS.map((preset) => {
          const blocked = tooFew(preset.format);
          return (
            <label key={preset.id} className={'settings-preset' + (blocked ? ' is-blocked' : '')}>
              <input type="radio" name="tournament-preset" value={preset.id} checked={current === preset.id} disabled={disabled || blocked}
                onChange={() => onChange(preset.format)} />
              <span className="settings-preset__body">
                <strong>{preset.label}</strong>
                <small>{blocked ? `Precisa de ${minimumTeams(preset.format)} times ou mais` : preset.detail}</small>
              </span>
            </label>
          );
        })}
      </div>
      <button type="button" className="settings-custom-toggle" aria-expanded={custom} onClick={() => setCustom((open) => !open)} disabled={disabled}>
        <Settings2 size={15} aria-hidden="true" /> {custom ? 'Esconder ajustes' : 'Personalizar formato'}{current === 'custom' && !custom ? ' · personalizado' : ''}
      </button>
      {custom && (
        <div className="settings-custom">
          <Segmented label="Estrutura" name="structure" value={structure} disabled={disabled} onChange={(next) => update({ structure: next })}
            options={Object.entries(STRUCTURES).map(([id, { short }]) => ({ value: id, label: short, disabled: tooFew({ ...format, structure: id }) }))} />
          {structure !== 'knockout' && (
            <Segmented label="Turnos" name="legs" value={format.legs} disabled={disabled} onChange={(next) => update({ legs: next })}
              options={[{ value: 1, label: 'Só ida' }, { value: 2, label: 'Ida e volta' }]} />
          )}
          {structure !== 'knockout' && (
            <Segmented label="Fase final" name="finals" value={finals} disabled={disabled} onChange={(next) => update({ finals: next })}
              options={finalsOptions(structure).map((id) => ({
                value: id, label: id === 'semis' && structure === 'groups' ? 'Semifinais (2 por grupo)' : id === 'final' && structure === 'groups' ? 'Final (1º de cada)' : FINALS[id].label,
                title: FINALS[id].detail, disabled: tooFew({ ...format, finals: id }),
              }))} />
          )}
          <div className="settings-custom__series">
            {structure !== 'knockout' && (
              <Segmented label={structure === 'groups' ? 'Jogos dos grupos' : 'Jogos de pontos'} name="bo-group" value={format.bestOf.group} disabled={disabled}
                onChange={(next) => update({ bestOf: { group: next } })} options={[1, 3].map((bo) => ({ value: bo, label: 'MD' + bo }))} />
            )}
            {hasPlayoffs && (
              <Segmented label={finals === 'triangular' ? 'Triangular' : 'Mata-mata'} name="bo-playoff" value={format.bestOf.playoff} disabled={disabled}
                onChange={(next) => update({ bestOf: { playoff: next } })} options={BEST_OF.map((bo) => ({ value: bo, label: 'MD' + bo }))} />
            )}
            {hasFinal && (
              <Segmented label="Final" name="bo-final" value={format.bestOf.final} disabled={disabled}
                onChange={(next) => update({ bestOf: { final: next } })} options={BEST_OF.map((bo) => ({ value: bo, label: 'MD' + bo }))} />
            )}
          </div>
        </div>
      )}
      <p className="settings-summary"><Swords size={14} aria-hidden="true" /> {formatSummary(format, teamCount)}</p>
      {tooFew(format) && <p className="settings-warning" role="alert">Este formato precisa de pelo menos {minimumTeams(format)} times.</p>}
    </div>
  );
}

// value: { teamCount, startingBalance, tournament }. locks: { draft, format } disable parts that can no longer change.
export function SettingsFields({ value, onChange, locks = {}, minimumTeams: captains = 0 }) {
  const set = (patch) => onChange({ ...value, ...patch });
  return (
    <div className="settings-fields">
      <div className="settings-fields__row">
        <TeamCount value={value.teamCount ?? TEAM_COUNT.default} minimum={captains} disabled={locks.draft} onChange={(teamCount) => set({ teamCount })} />
        <Coins_ value={value.startingBalance} disabled={locks.draft} onChange={(startingBalance) => set({ startingBalance })} />
      </div>
      {locks.draftReason && <p className="settings-note">{locks.draftReason}</p>}
      <FormatPicker value={value.tournament} teamCount={value.teamCount ?? TEAM_COUNT.default} disabled={locks.format} onChange={(tournament) => set({ tournament })} />
      {locks.formatReason && <p className="settings-note">{locks.formatReason}</p>}
    </div>
  );
}

export function formatProblemFor(settings) {
  const teams = settings.teamCount ?? TEAM_COUNT.default;
  return minimumTeams(settings.tournament) > teams ? `O formato escolhido precisa de pelo menos ${minimumTeams(settings.tournament)} times.` : '';
}
