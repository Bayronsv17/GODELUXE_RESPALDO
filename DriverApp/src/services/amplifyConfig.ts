import { Amplify } from 'aws-amplify';
import { generateClient } from 'aws-amplify/api';
import amplifyRuntimeConfig from '../config/amplifyRuntimeConfig';

let isConfigured = false;

export const configureAmplify = () => {
  if (isConfigured) return;
  Amplify.configure(amplifyRuntimeConfig as any);
  isConfigured = true;
};

configureAmplify();

export const authClient = generateClient({ authMode: 'userPool' }) as any;
