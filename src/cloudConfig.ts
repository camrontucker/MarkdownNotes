/**
 * Public app IDs from each provider's developer console (see docs/cloud-setup.md).
 * These aren't secrets: browser sign-in uses PKCE / the token flow, which needs no client secret.
 * A provider with an empty ID is shown as "not set up".
 */
export const CLOUD_CLIENT_IDS = {
  dropbox: '',
  onedrive: '',
  google: '',
};
