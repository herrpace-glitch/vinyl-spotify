// Name der App – an einer Stelle, weil er sich noch ändern wird.
export const APP_NAME = 'Spotify on Vinyl';

// Spotify Client ID ist bei PKCE nicht geheim und darf im Repo stehen.
export const SPOTIFY_CLIENT_ID = '20286ba85dfa4f6bb144d66098084ee6';

// Muss exakt so im Spotify-Dashboard als Redirect URI eingetragen sein.
export const REDIRECT_URI = 'https://herrpace-glitch.github.io/vinyl-spotify/';

export const SPOTIFY_SCOPES = 'user-read-playback-state user-modify-playback-state';
