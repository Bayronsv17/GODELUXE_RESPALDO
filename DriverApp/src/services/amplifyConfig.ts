import { Amplify } from 'aws-amplify';
import { generateClient } from 'aws-amplify/api';
import { awsConfig } from '../../config/awsConfig';

let isConfigured = false;

export const configureAmplify = () => {
  if (isConfigured) return;
  Amplify.configure(awsConfig);
  isConfigured = true;
};

configureAmplify();

// Client configurado con API_KEY como authMode por defecto (godeluxe-dev)
export const client = generateClient({ authMode: 'apiKey' }) as any;
