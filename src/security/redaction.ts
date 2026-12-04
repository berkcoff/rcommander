const sensitiveAssignment = /\b(password|passwd|pwd|credential|token|access[_-]?token|refresh[_-]?token|secret|client[_-]?secret|api[_-]?key|authorization|private[_-]?key)\b(\s*[:=]\s*)(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi;
const authScheme = /\b(Bearer|Basic)\s+[A-Za-z0-9._~+\/=-]+/gi;
const querySecret = /([?&](?:access_token|refresh_token|token|api_key|secret)=)[^&\s]+/gi;
const privateKeyBlock = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g;

export function redactText(input: string, knownSecrets: readonly string[] = []): string {
  let output = input
    .replace(privateKeyBlock, '[REDACTED_PRIVATE_KEY]')
    .replace(authScheme, '$1 [REDACTED]')
    .replace(sensitiveAssignment, (_match, key: string, separator: string) => key + separator + '[REDACTED]')
    .replace(querySecret, '$1[REDACTED]');

  for (const secret of knownSecrets) {
    if (secret.length > 0) output = output.split(secret).join('[REDACTED]');
  }
  return output;
}

export function redactValue(value: unknown, knownSecrets: readonly string[] = []): unknown {
  if (typeof value === 'string') return redactText(value, knownSecrets);
  if (Array.isArray(value)) return value.map((item) => redactValue(item, knownSecrets));
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value)) {
      if (/password|passwd|pwd|credential|token|secret|api[_-]?key|authorization|private[_-]?key/i.test(key)) {
        result[key] = '[REDACTED]';
      } else {
        result[key] = redactValue(nested, knownSecrets);
      }
    }
    return result;
  }
  return value;
}
