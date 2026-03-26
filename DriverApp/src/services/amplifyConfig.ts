import { Amplify } from 'aws-amplify';
import { generateClient } from 'aws-amplify/data';
import { awsConfig } from '../../config/awsConfig';

let isConfigured = false;

export const configureAmplify = () => {
  if (isConfigured) return;
  Amplify.configure(awsConfig);
  isConfigured = true;
};

configureAmplify();

export const client = generateClient() as any;
