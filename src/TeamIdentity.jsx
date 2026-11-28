import { useState } from 'react';
import leagueLogos from '../server/team-logos.json';
import './team-identity.css';

const logoImages = new Map(Object.values(leagueLogos).flatMap(({ teams }) =>
  teams.map(({ id, image }) => [id, image]),
));

export function teamName(team, player) {
  return team?.name || (player?.nick ? 'Time de ' + player.nick : 'Time');
}

export function teamLogoSource(team) {
  return team?.logo || logoImages.get(team?.logoId);
}

function TeamImage({ source, fallback, className, loading }) {
  const [failed, setFailed] = useState(false);
  if (failed) return fallback;
  return (
    <span className={`roster-avatar team-logo ${className}`} aria-hidden="true">
      <img src={source} alt="" decoding="async" loading={loading} referrerPolicy="no-referrer" onError={() => setFailed(true)} />
    </span>
  );
}

export function TeamLogo({ team, fallback = null, className = '', loading = 'lazy' }) {
  const source = teamLogoSource(team);
  const logoClass = team?.logo ? 'team-logo--custom ' + className : className;
  return source ? <TeamImage key={source} source={source} fallback={fallback} className={logoClass} loading={loading} /> : fallback;
}
