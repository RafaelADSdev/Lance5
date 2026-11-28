export const BRAND_WORDMARK = 'Lance';
export const BRAND_NUMBER = '5';
export const BRAND_NAME = `${BRAND_WORDMARK} ${BRAND_NUMBER}`;

export function brandTitle(page) {
  return `${page} • ${BRAND_NAME}`;
}
