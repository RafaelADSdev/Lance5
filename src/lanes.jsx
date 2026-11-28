import './lanes.css';

export const lanes = {
  top: 'Top',
  jungle: 'Jungle',
  mid: 'Mid',
  adc: 'ADC',
  support: 'Suporte',
  fill: 'Fill',
};

const mapRoutes = {
  top: 'M20 5H7L4 8v11',
  mid: 'M5 19 19 5',
  adc: 'M4 19h13l3-3V4',
};

const symbols = {
  jungle: 'M12 2 15 8l-3 7-3-7 3-6ZM3 7l5 3 3 9-4-3L3 7Zm18 0-4 9-4 3 3-9 5-3Zm-9 13 2 2h-4l2-2Z',
  support: 'M12 3 15 8l-3 5-3-5 3-5ZM2 7l6 3 2 4-5-2L2 7Zm20 0-3 5-5 2 2-4 6-3Zm-10 8 3 3-3 4-3-4 3-3Z',
  fill: 'M12 2l3 4-3 3-3-3 3-4Zm10 10-4 3-3-3 3-3 4 3ZM12 22l-3-4 3-3 3 3-3 4ZM2 12l4-3 3 3-3 3-4-3Z',
};

export function LaneIcon({ lane }) {
  const route = Object.hasOwn(mapRoutes, lane) ? mapRoutes[lane] : null;
  const symbol = Object.hasOwn(symbols, lane) ? symbols[lane] : symbols.fill;

  return (
    <svg className="lane-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      {route ? <>
        <path d="M4 19V8l3-3h13v11l-3 3H4m1 0L19 5" fill="none" stroke="currentColor" strokeWidth="1.65"
          strokeLinejoin="round" opacity=".38" />
        <path d={route} fill="none" stroke="currentColor" strokeWidth="2.65" strokeLinecap="round" strokeLinejoin="round" />
      </> : <path d={symbol} fill="currentColor" />}
    </svg>
  );
}

export function LaneSelect({ value, onChange, disabled, placeholder = 'Selecione uma lane' }) {
  return (
    <span className="lane-select">
      {value && <LaneIcon lane={value} />}
      <select name="lane" value={value} onChange={onChange} required disabled={disabled}>
        <option value="" disabled>{placeholder}</option>
        {Object.entries(lanes).map(([lane, label]) => <option key={lane} value={lane}>{label}</option>)}
      </select>
    </span>
  );
}
