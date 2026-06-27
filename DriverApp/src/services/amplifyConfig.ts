import { Amplify } from 'aws-amplify';
import { generateClient } from 'aws-amplify/api';
import amplifyRuntimeConfig from '../config/amplifyRuntimeConfig';

let isConfigured = false;

export const configureAmplify = () => {
  if (isConfigured) return;
  try {
    Amplify.configure(amplifyRuntimeConfig as any);
    isConfigured = true;
  } catch (e) {
    void e;
  }
};

configureAmplify();

export const client = generateClient({ authMode: 'apiKey' }) as any;
export const authClient = generateClient({ authMode: 'userPool' }) as any;
