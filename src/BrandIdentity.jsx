import { BRAND_NUMBER, BRAND_WORDMARK } from './brand.js';

export function BrandIdentity() {
  return (
    <span className="brand-identity">
      <img className="brand-mark" src="/lance5-mark.png" alt="" width="40" height="40" />
      <span className="brand-type">{BRAND_WORDMARK} <strong>{BRAND_NUMBER}</strong></span>
    </span>
  );
}
