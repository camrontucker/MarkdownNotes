/**
 * Public app IDs from each provider's developer console (see docs/cloud-setup.md).
 * These aren't secrets: browser sign-in uses PKCE / the token flow, which needs no client secret.
 * A provider with an empty ID is shown as "not set up".
 */
export const CLOUD_CLIENT_IDS = {
  dropbox: '',
  onedrive: '8284b7a9-757d-42c3-aa44-1e15f8746217',
  google: '345693641817-31nau3c7mhjio1qu9cs5nf5lge988up8.apps.googleusercontent.com',
};
