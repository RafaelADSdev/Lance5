import adcIcon from './assets/lane-icons/Position_Gold-Bot.png';
import jungleIcon from './assets/lane-icons/Position_Gold-Jungle.png';
import midIcon from './assets/lane-icons/Position_Gold-Mid.png';
import supportIcon from './assets/lane-icons/Position_Gold-Support.png';
import topIcon from './assets/lane-icons/Position_Gold-Top.png';
import fillIcon from './assets/lane-icons/Specialist_icon.png';
import './lanes.css';

export const lanes = {
  top: 'Top',
  jungle: 'Jungle',
  mid: 'Mid',
  adc: 'ADC',
  support: 'Suporte',
  fill: 'Fill',
};

const roleIcons = {
  top: topIcon,
  jungle: jungleIcon,
  mid: midIcon,
  adc: adcIcon,
  support: supportIcon,
  fill: fillIcon,
};

export function LaneIcon({ lane }) {
  if (Object.hasOwn(roleIcons, lane)) {
    return <img className="lane-icon" src={roleIcons[lane]} width={72} height={72} alt="" aria-hidden="true" />;
  }

  return (
    <svg className="lane-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
      <path d="M12 2l3 4-3 3-3-3 3-4Zm10 10-4 3-3-3 3-3 4 3ZM12 22l-3-4 3-3 3 3-3 4ZM2 12l4-3 3 3-3 3-4-3Z" fill="currentColor" />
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

export function LanePicker({ value, onChange, disabled, name = 'lane', label = 'Lane principal' }) {
  return (
    <fieldset className="lane-picker" disabled={disabled}>
      <legend>{label}</legend>
      <div className="lane-picker__options">
        {Object.entries(lanes).map(([lane, title]) => (
          <label key={lane} className="lane-picker__option">
            <input type="radio" name={name} value={lane} checked={value === lane} onChange={() => onChange(lane)} required />
            <LaneIcon lane={lane} />
            <span>{title}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}
