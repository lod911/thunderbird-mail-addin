/** Ein Eintrag in An, Cc oder Bcc. */
export type Recipient =
  | { kind: 'address'; name: string; email: string }
  /** Verteilerliste aus dem Adressbuch; `id` ist die Kennung von Thunderbird */
  | { kind: 'mailingList'; id: string; name: string }
