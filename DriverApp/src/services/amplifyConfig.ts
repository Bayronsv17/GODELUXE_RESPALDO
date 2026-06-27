import { Amplify } from 'aws-amplify';
import { generateClient } from 'aws-amplify/api';
import amplifyConfigJson from '../amplifyconfiguration.json';

let isConfigured = false;

export const configureAmplify = () => {
  if (isConfigured) return;
  try {
    Amplify.configure(amplifyConfigJson as any);
    isConfigured = true;
    console.log('[AmplifyConfig] Configuración estable cargada desde amplifyconfiguration.json.');
  } catch (e) {
    console.error('[AmplifyConfig] Error al configurar:', e);
  }
};

configureAmplify();

export const client = generateClient({ authMode: 'apiKey' }) as any;
export const authClient = generateClient({ authMode: 'userPool' }) as any;
