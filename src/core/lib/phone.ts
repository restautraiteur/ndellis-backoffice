/**
 * Numéro au format international, sans « + » : « 77 123 45 67 », « +221 77… » et « 00221 77… » donnent
 * 221771234567. Renvoie null si le numéro saisi par le client ne peut pas être joint (chiffre manquant…).
 */
export function intlPhone(phone: string): string | null {
  const digits = phone.replace(/\D/g, "").replace(/^00/, "");
  const intl = digits.length === 9 && !digits.startsWith("0") ? `221${digits}` : digits;
  if (intl.startsWith("221")) return intl.length === 12 ? intl : null;
  return /^[1-9]\d{9,14}$/.test(intl) ? intl : null;
}
