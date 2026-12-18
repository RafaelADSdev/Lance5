import adcIcon from './assets/lane-icons/Position_Gold-Bot.png';
import jungleIcon from './assets/lane-icons/Position_Gold-Jungle.png';
import midIcon from './assets/lane-icons/Position_Gold-Mid.png';
import supportIcon from './assets/lane-icons/Position_Gold-Support.png';
import topIcon from './assets/lane-icons/Position_Gold-Top.png';
import fillIcon from './assets/lane-icons/Specialist_icon.png';
import { lanes } from './lanes.jsx';
import { teamLogoSource, teamName } from './TeamIdentity.jsx';
import { formatSummary, tournamentFormatOf } from '../server/tournament-format.mjs';

const laneIcons = { top: topIcon, jungle: jungleIcon, mid: midIcon, adc: adcIcon, support: supportIcon, fill: fillIcon };
const laneOrder = ['top', 'jungle', 'mid', 'adc', 'support', 'fill'];
const display = '"Barlow Condensed", "Arial Narrow", sans-serif';
const body = 'Manrope, system-ui, sans-serif';
const color = { ink: '#071430', panel: '#142e59', panelDeep: '#0b1d40', line: '#2b4874', text: '#f5f8ff', muted: '#bbcee9', accent: '#8fbcff', brand: '#174fce' };

const WIDTH = 1920;
const PAD_X = 88;
const GAP = 36;
const GRID_TOP = 260;
const FOOTER = 98;
const HEADER_H = 172;
const ROW_H = 104;

export function lineupTeams(room) {
  const playerById = new Map(room.players.map((player) => [player.id, player]));
  return room.teams.flatMap((team) => {
    const captain = playerById.get(team.captainId);
    if (!captain) return [];
    const picks = team.players.map(({ playerId }) => playerById.get(playerId)).filter((player) => player && player.id !== captain.id);
    const members = [captain, ...picks].sort((a, b) => rank(a.lane) - rank(b.lane));
    return [{ team, captain, name: teamName(team, captain), logo: teamLogoSource(team), members }];
  });
}

function rank(lane) {
  const index = laneOrder.indexOf(lane);
  return index < 0 ? laneOrder.length : index;
}

function loadImage(src) {
  if (!src) return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    image.crossOrigin = 'anonymous';
    image.referrerPolicy = 'no-referrer';
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

function columnsFor(count) {
  if (count <= 4) return Math.max(count, 1);
  return count <= 6 ? 3 : 4;
}

function spaced(ctx, text, x, y, spacing) {
  let cursor = x;
  for (const char of text) {
    ctx.fillText(char, cursor, y);
    cursor += ctx.measureText(char).width + spacing;
  }
  return cursor - spacing;
}

function spacedWidth(ctx, text, spacing) {
  return [...text].reduce((total, char) => total + ctx.measureText(char).width + spacing, -spacing);
}

function ellipsis(ctx, text, max) {
  if (ctx.measureText(text).width <= max) return text;
  let cut = text;
  while (cut.length > 1 && ctx.measureText(cut + '…').width > max) cut = cut.slice(0, -1);
  return cut.trimEnd() + '…';
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

function cover(ctx, image, x, y, w, h) {
  const scale = Math.max(w / image.width, h / image.height);
  const sw = w / scale;
  const sh = h / scale;
  ctx.drawImage(image, (image.width - sw) / 2, (image.height - sh) / 2, sw, sh, x, y, w, h);
}

function initials(nick) {
  return (nick || '?').trim().split(/\s+/).slice(0, 2).map((word) => Array.from(word)[0]).join('').toUpperCase();
}

function drawAvatar(ctx, image, nick, x, y, size, ring) {
  ctx.save();
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  ctx.fillStyle = color.panelDeep;
  ctx.fill();
  ctx.clip();
  if (image) cover(ctx, image, x, y, size, size);
  else {
    ctx.fillStyle = color.text;
    ctx.font = `800 ${size * 0.36}px ${body}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials(nick), x + size / 2, y + size / 2 + 1);
  }
  ctx.restore();
  ctx.beginPath();
  ctx.arc(x + size / 2, y + size / 2, size / 2 - 1, 0, Math.PI * 2);
  ctx.lineWidth = 2;
  ctx.strokeStyle = ring;
  ctx.stroke();
}

function drawCard(ctx, entry, index, x, y, w, images) {
  const rows = Math.max(entry.members.length, 5);
  const h = HEADER_H + 30 + rows * ROW_H;

  ctx.save();
  ctx.shadowColor = '#00000088';
  ctx.shadowBlur = 60;
  ctx.shadowOffsetY = 30;
  roundRect(ctx, x, y, w, h, 22);
  const fill = ctx.createLinearGradient(0, y, 0, y + h);
  fill.addColorStop(0, '#142e59f0');
  fill.addColorStop(1, '#0b1d40f5');
  ctx.fillStyle = fill;
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRect(ctx, x, y, w, h, 22);
  ctx.clip();
  const glow = ctx.createLinearGradient(x, 0, x + w, 0);
  glow.addColorStop(0, '#174fce40');
  glow.addColorStop(1, '#174fce00');
  ctx.fillStyle = glow;
  ctx.fillRect(x, y, w, HEADER_H);
  const bar = ctx.createLinearGradient(x, 0, x + w, 0);
  bar.addColorStop(0, color.accent);
  bar.addColorStop(0.6, color.brand);
  bar.addColorStop(1, '#174fce00');
  ctx.fillStyle = bar;
  ctx.fillRect(x, y + HEADER_H - 2, w, 4);
  ctx.restore();

  roundRect(ctx, x + 0.5, y + 0.5, w - 1, h - 1, 22);
  ctx.lineWidth = 1;
  ctx.strokeStyle = color.line;
  ctx.stroke();

  const logoSize = w < 480 ? 96 : 116;
  const logoX = x + 28;
  const logoY = y + (HEADER_H - logoSize) / 2;
  roundRect(ctx, logoX - 6, logoY - 6, logoSize + 12, logoSize + 12, 22);
  ctx.fillStyle = '#8fbcff1f';
  ctx.fill();
  ctx.save();
  roundRect(ctx, logoX, logoY, logoSize, logoSize, 18);
  ctx.fillStyle = color.ink;
  ctx.fill();
  ctx.clip();
  const logo = images.get(entry.logo) || images.get(entry.captain.photo);
  if (logo) {
    if (images.get(entry.logo) && entry.team.logo) {
      const scale = Math.min(logoSize / logo.width, logoSize / logo.height);
      const lw = logo.width * scale;
      const lh = logo.height * scale;
      ctx.drawImage(logo, logoX + (logoSize - lw) / 2, logoY + (logoSize - lh) / 2, lw, lh);
    } else if (images.get(entry.logo)) {
      ctx.drawImage(logo, logoX + 12, logoY + 12, logoSize - 24, logoSize - 24);
    } else cover(ctx, logo, logoX, logoY, logoSize, logoSize);
  } else {
    ctx.fillStyle = color.text;
    ctx.font = `italic 800 ${logoSize * 0.5}px ${display}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(initials(entry.name), logoX + logoSize / 2, logoY + logoSize / 2);
  }
  ctx.restore();
  roundRect(ctx, logoX, logoY, logoSize, logoSize, 18);
  ctx.lineWidth = 2;
  ctx.strokeStyle = color.accent;
  ctx.stroke();

  const textX = logoX + logoSize + 24;
  const textMax = x + w - 28 - textX;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = color.accent;
  ctx.font = `700 17px ${display}`;
  spaced(ctx, `TIME ${index + 1}`, textX, y + 64, 4.8);
  let size = 58;
  const title = entry.name.toUpperCase();
  ctx.font = `italic 800 ${size}px ${display}`;
  while (size > 34 && ctx.measureText(title).width > textMax) {
    size -= 2;
    ctx.font = `italic 800 ${size}px ${display}`;
  }
  ctx.fillStyle = color.text;
  ctx.fillText(ellipsis(ctx, title, textMax), textX, y + 114);
  ctx.fillStyle = color.muted;
  ctx.font = `600 17px ${body}`;
  ctx.fillText(ellipsis(ctx, `Capitão · ${entry.captain.nick}`, textMax), textX, y + 144);

  const compact = w < 480;
  let rowY = y + HEADER_H + 12;
  entry.members.forEach((player, rowIndex) => {
    const isCaptain = player.id === entry.captain.id;
    const rx = x + 18;
    const rw = w - 36;
    if (isCaptain) {
      roundRect(ctx, rx, rowY, rw, ROW_H, 14);
      ctx.fillStyle = '#8fbcff18';
      ctx.fill();
      ctx.lineWidth = 1;
      ctx.strokeStyle = '#8fbcff55';
      ctx.stroke();
    } else if (rowIndex > 0 && entry.members[rowIndex - 1].id !== entry.captain.id) {
      ctx.fillStyle = '#2b487480';
      ctx.fillRect(rx, rowY, rw, 1);
    }
    const mid = rowY + ROW_H / 2;
    const icon = images.get(laneIcons[player.lane]);
    if (icon) ctx.drawImage(icon, rx + 12, mid - 20, 40, 40);
    let avatarX = rx + 12 + 40 + 14;
    if (!compact) {
      ctx.fillStyle = color.muted;
      ctx.font = `700 19px ${display}`;
      ctx.textBaseline = 'middle';
      spaced(ctx, (lanes[player.lane] || '').toUpperCase(), avatarX, mid + 1, 2.6);
      avatarX += 78 + 14;
    }
    drawAvatar(ctx, images.get(player.photo), player.nick, avatarX, mid - 30, 60, isCaptain ? color.accent : color.line);
    const nickX = avatarX + 60 + 14;
    const badge = isCaptain ? 34 : 0;
    ctx.fillStyle = color.text;
    ctx.font = `800 ${compact ? 24 : 27}px ${body}`;
    ctx.textBaseline = 'middle';
    ctx.fillText(ellipsis(ctx, player.nick, rx + rw - 12 - badge - (badge ? 12 : 0) - nickX), nickX, mid + 1);
    if (isCaptain) {
      const bx = rx + rw - 12 - badge;
      roundRect(ctx, bx, mid - 17, 34, 34, 9);
      ctx.fillStyle = color.accent;
      ctx.fill();
      ctx.fillStyle = color.ink;
      ctx.font = `italic 800 20px ${display}`;
      ctx.textAlign = 'center';
      ctx.fillText('C', bx + 17, mid + 1);
      ctx.textAlign = 'left';
    }
    rowY += ROW_H;
  });
  ctx.textBaseline = 'alphabetic';
  return h;
}

export async function renderLineupImage(room, { scale = 2 } = {}) {
  const entries = lineupTeams(room);
  const columns = columnsFor(entries.length);
  const gridRows = Math.ceil(entries.length / columns);
  const cardW = (WIDTH - PAD_X * 2 - GAP * (columns - 1)) / columns;
  const cardH = HEADER_H + 30 + Math.max(5, ...entries.map((entry) => entry.members.length)) * ROW_H;
  const height = GRID_TOP + gridRows * cardH + (gridRows - 1) * GAP + FOOTER;

  const sources = new Set(['/resenha-arena.webp', '/lance5-mark.png', ...Object.values(laneIcons)]);
  entries.forEach((entry) => {
    if (entry.logo) sources.add(entry.logo);
    if (entry.captain.photo) sources.add(entry.captain.photo);
    entry.members.forEach((player) => player.photo && sources.add(player.photo));
  });
  const [images] = await Promise.all([
    Promise.all([...sources].map(async (src) => [src, await loadImage(src)])).then((pairs) => new Map(pairs)),
    document.fonts?.load ? Promise.all([
      document.fonts.load(`italic 800 40px ${display}`),
      document.fonts.load(`700 20px ${display}`),
      document.fonts.load(`600 20px ${body}`),
      document.fonts.load(`800 20px ${body}`),
    ]).catch(() => {}) : null,
  ]);

  const canvas = document.createElement('canvas');
  canvas.width = WIDTH * scale;
  canvas.height = height * scale;
  const ctx = canvas.getContext('2d');
  ctx.scale(scale, scale);

  ctx.fillStyle = color.ink;
  ctx.fillRect(0, 0, WIDTH, height);
  const arena = images.get('/resenha-arena.webp');
  if (arena) {
    ctx.globalAlpha = 0.22;
    cover(ctx, arena, 0, 0, WIDTH, height);
    ctx.globalAlpha = 1;
  }
  const radial = ctx.createRadialGradient(WIDTH / 2, 0, 0, WIDTH / 2, 0, WIDTH * 0.6);
  radial.addColorStop(0, '#174fce55');
  radial.addColorStop(1, '#174fce00');
  ctx.fillStyle = radial;
  ctx.fillRect(0, 0, WIDTH, height);
  const fade = ctx.createLinearGradient(0, 0, 0, height);
  fade.addColorStop(0, '#07143000');
  fade.addColorStop(0.55, '#071430cc');
  fade.addColorStop(1, '#071430');
  ctx.fillStyle = fade;
  ctx.fillRect(0, 0, WIDTH, height);

  ctx.fillStyle = color.accent;
  ctx.fillRect(PAD_X, 76, 44, 3);
  ctx.font = `700 22px ${display}`;
  ctx.textBaseline = 'middle';
  spaced(ctx, `${(room.name || 'Lance 5').toUpperCase()} · LEAGUE OF LEGENDS`, PAD_X + 58, 78, 7);
  ctx.textBaseline = 'alphabetic';
  ctx.font = `italic 800 132px ${display}`;
  ctx.fillStyle = color.text;
  ctx.fillText('ESCALA', PAD_X, 210);
  ctx.fillStyle = color.accent;
  ctx.fillText('ÇÕES', PAD_X + ctx.measureText('ESCALA').width, 210);

  ctx.font = `italic 800 40px ${display}`;
  const brand = 'LANCE 5';
  const brandW = ctx.measureText(brand).width;
  const markX = WIDTH - PAD_X - brandW - 16 - 64;
  const mark = images.get('/lance5-mark.png');
  if (mark) ctx.drawImage(mark, markX, 148, 64, 64);
  ctx.fillStyle = color.text;
  ctx.textBaseline = 'middle';
  ctx.fillText(brand, markX + 64 + 16, 182);
  ctx.textBaseline = 'alphabetic';

  entries.forEach((entry, index) => {
    const row = Math.floor(index / columns);
    const inRow = Math.min(columns, entries.length - row * columns);
    const offset = (columns - inRow) * (cardW + GAP) / 2;
    const x = PAD_X + offset + (index % columns) * (cardW + GAP);
    const y = GRID_TOP + row * (cardH + GAP);
    drawCard(ctx, entry, index, x, y, cardW, images);
  });

  const footerY = height - 45;
  ctx.font = `700 20px ${display}`;
  ctx.textBaseline = 'middle';
  ctx.fillStyle = color.muted;
  const left = `${entries.length} TIMES · 5 JOGADORES`;
  spaced(ctx, left, PAD_X, footerY, 4.8);
  if (room.tournament || room.settings?.tournament) {
    const middle = formatSummary(tournamentFormatOf(room)).toUpperCase();
    spaced(ctx, middle, (WIDTH - spacedWidth(ctx, middle, 4.8)) / 2, footerY, 4.8);
  }
  const host = window.location.host.toUpperCase();
  spaced(ctx, host, WIDTH - PAD_X - spacedWidth(ctx, host, 4.8), footerY, 4.8);

  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Não foi possível gerar a imagem.'))), 'image/png');
  });
}

export function lineupFileName(room) {
  const slug = (room.name || room.id || 'times').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  return `escalacoes-${slug || 'times'}.png`;
}

export async function downloadLineupImage(room) {
  const blob = await renderLineupImage(room);
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = lineupFileName(room);
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
