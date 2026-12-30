#!/usr/bin/env node
// Print the service application for manual import in OhAuth /service.
import { pathToFileURL } from 'node:url';

export function onboarding(origin = 'http://localhost:3055') {
  const url = new URL(origin);
  if (origin !== url.origin || !(url.protocol === 'https:' ||
    (url.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname)))) {
    throw new Error('Use an HTTPS origin (or HTTP loopback) without a trailing slash.');
  }
  return {
    serviceKey: 'afterroom', category: 'game', name: 'Afterroom',
    description: 'Seeded first-person cooperative escape rooms with private invitations.',
    requesterName: 'Replaced by the OhAuth service request form',
    requesterEmail: 'replaced-by-service@example.com',
    permissions: [
      { key: 'player', label: 'Player', description: 'Existing player role. All signed-in accounts can add friends and invite them to a lobby.' },
    ],
    oidcClients: [{
      clientId: 'afterroom-web', clientType: 'confidential', requirePkce: true,
      redirectUris: [origin + '/auth/callback'], postLogoutRedirectUris: [origin + '/'],
      allowedScopes: ['openid', 'profile', 'email', 'service.permission'],
    }],
    serviceCredentials: [],
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(JSON.stringify(onboarding(process.env.PUBLIC_ORIGIN), null, 2));
}
