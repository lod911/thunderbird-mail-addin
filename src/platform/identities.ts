export interface IdentitySignature {
  /** Anzeigename, z. B. «Anna Beispiel <anna@example.com>» */
  label: string
  signature: string
  isPlainText: boolean
}

export async function loadSignature(identityId: string): Promise<IdentitySignature> {
  const identity = await messenger.identities.get(identityId)
  if (!identity) throw new Error(`Identität nicht gefunden: ${identityId}`)
  return {
    label: identity.name ? `${identity.name} <${identity.email}>` : (identity.email ?? ''),
    signature: identity.signature ?? '',
    isPlainText: identity.signatureIsPlainText !== false,
  }
}

export async function saveSignature(identityId: string, html: string): Promise<void> {
  await messenger.identities.update(identityId, { signature: html, signatureIsPlainText: false })
}
