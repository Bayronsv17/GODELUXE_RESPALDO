import CryptoJS from 'crypto-js';

const APP_SALT = 'GODELUX_SECURE_CHAT_v1';

const [orderIdArg] = process.argv.slice(2);

if (!orderIdArg || !orderIdArg.trim()) {
  console.error('Uso: npm run smoke:chat -- <orderId>');
  process.exit(1);
}

const orderId = orderIdArg.trim();
const apiUrl = process.env.AMPLIFY_DATA_URL;
const apiKey = process.env.AMPLIFY_DATA_API_KEY;

if (!apiUrl || !apiKey) {
  console.error('Faltan AMPLIFY_DATA_URL y/o AMPLIFY_DATA_API_KEY en el entorno');
  process.exit(1);
}

const deriveKey = (seed) =>
  CryptoJS.SHA256(APP_SALT + seed).toString();

const isHexIv = (value) => /^[0-9a-fA-F]{32}$/.test(value);

const decryptWithIv = (ciphertext, ivWordArray, key) => {
  const cipherParams = CryptoJS.lib.CipherParams.create({
    ciphertext: CryptoJS.enc.Base64.parse(ciphertext),
  });

  const decrypted = CryptoJS.AES.decrypt(cipherParams, CryptoJS.enc.Hex.parse(key), {
    iv: ivWordArray,
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7,
  });

  return decrypted.toString(CryptoJS.enc.Utf8);
};

const looksLikeReadableText = (value) => {
  const normalized = typeof value === 'string' ? value.trim() : '';
  if (!normalized) return false;
  if (normalized.length > 500) return false;

  const hasCommonChars = /[A-Za-zÁÉÍÓÚáéíóúÑñ0-9]/.test(normalized);
  const printableOnly = /^[\p{L}\p{N}\p{P}\p{Zs}\n\r\t]+$/u.test(normalized);

  return hasCommonChars && printableOnly;
};

const tryDecryptMessage = (ciphertext, iv, key) => {
  const ivCandidates = isHexIv(iv)
    ? [CryptoJS.enc.Hex.parse(iv)]
    : [CryptoJS.enc.Base64.parse(iv), CryptoJS.enc.Hex.parse(iv)];

  for (const ivCandidate of ivCandidates) {
    try {
      const result = decryptWithIv(ciphertext, ivCandidate, key);
      if (looksLikeReadableText(result)) {
        return result;
      }
    } catch {
      // no-op
    }
  }

  return null;
};

const decryptMessage = (ciphertext, iv, key) => {
  try {
    return tryDecryptMessage(ciphertext, iv, key) ?? '[mensaje no disponible]';
  } catch {
    return '[mensaje no disponible]';
  }
};

const buildCandidateSeeds = (msg, baseOrderId) => {
  const rawCandidates = [
    baseOrderId,
    msg.orderId,
    baseOrderId?.toLowerCase?.(),
    baseOrderId?.toUpperCase?.(),
    baseOrderId?.replaceAll?.('-', ''),
    msg.orderId?.replaceAll?.('-', ''),
    msg.senderId,
    `${msg.senderId ?? ''}:${baseOrderId}`,
    `${baseOrderId}:${msg.senderId ?? ''}`,
    msg.id,
  ];

  const unique = new Set(
    rawCandidates
      .filter((candidate) => typeof candidate === 'string' && candidate.trim().length > 0)
      .map((candidate) => candidate.trim()),
  );

  return Array.from(unique);
};

const query = `
  query MessagesByOrderId($orderId: ID!) {
    messagesByOrderId(orderId: $orderId, sortDirection: ASC, limit: 100) {
      items {
        id
        orderId
        senderId
        senderRole
        content
        iv
        createdAt
      }
    }
  }
`;

const response = await fetch(apiUrl, {
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'x-api-key': apiKey,
  },
  body: JSON.stringify({
    query,
    variables: { orderId },
  }),
});

const payload = await response.json();

if (!response.ok || payload.errors) {
  console.error(
    JSON.stringify(
      {
        status: response.status,
        errors: payload.errors ?? null,
      },
      null,
      2,
    ),
  );
  process.exit(1);
}

const items = payload?.data?.messagesByOrderId?.items ?? [];
const key = deriveKey(orderId);

const report = items.map((msg) => ({
  id: msg.id,
  senderId: msg.senderId,
  senderRole: msg.senderRole,
  createdAt: msg.createdAt,
  orderId: msg.orderId,
  hasIv: Boolean(msg.iv),
  plaintext: decryptMessage(msg.content, msg.iv, key),
}));

const failedMessages = items.filter((msg) => {
  const plaintext = decryptMessage(msg.content, msg.iv, key);
  return plaintext === '[mensaje no disponible]';
});

const diagnostics = failedMessages.map((msg) => {
  const candidateSeeds = buildCandidateSeeds(msg, orderId);
  let match = null;

  for (const seed of candidateSeeds) {
    const candidateKey = deriveKey(seed);
    const decrypted = tryDecryptMessage(msg.content, msg.iv, candidateKey);
    if (decrypted) {
      match = {
        seed,
        plaintext: decrypted,
      };
      break;
    }
  }

  return {
    id: msg.id,
    senderId: msg.senderId,
    senderRole: msg.senderRole,
    orderId: msg.orderId,
    iv: msg.iv,
    matchedCandidate: match,
    triedSeeds: candidateSeeds,
  };
});

console.log(
  JSON.stringify(
    {
      orderId,
      total: report.length,
      failedDecryptCount: diagnostics.length,
      sample: report.slice(-10),
      diagnostics,
    },
    null,
    2,
  ),
);