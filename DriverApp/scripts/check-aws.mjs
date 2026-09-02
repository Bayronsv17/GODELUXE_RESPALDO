import fs from 'node:fs';
import path from 'node:path';

const projectRoot = process.cwd();
const readJson = (filePath) => JSON.parse(fs.readFileSync(filePath, 'utf8'));

const getLocalAmplifyCredentials = () => {
  const localEnvInfoPath = path.join(projectRoot, 'amplify', '.config', 'local-env-info.json');
  const localAwsInfoPath = path.join(projectRoot, 'amplify', '.config', 'local-aws-info.json');
  if (!fs.existsSync(localEnvInfoPath) || !fs.existsSync(localAwsInfoPath)) return undefined;
  const environment = readJson(localEnvInfoPath).envName;
  const awsConfigPath = readJson(localAwsInfoPath)[environment]?.awsConfigFilePath;
  if (!awsConfigPath || !fs.existsSync(awsConfigPath)) return undefined;
  return readJson(awsConfigPath).credentials;
};

console.log('Credentials available:', Boolean(getLocalAmplifyCredentials()));
