export const config = {
  apiUrl: import.meta.env.PUBLIC_FACESMITH_API_URL || '',
  siteKey: import.meta.env.PUBLIC_TURNSTILE_SITE_KEY || '',
  baseUrl: import.meta.env.BASE_URL,
};
