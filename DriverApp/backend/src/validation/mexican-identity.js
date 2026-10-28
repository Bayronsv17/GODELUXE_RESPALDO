// Pure validation shared by the native form and the deployed backend.
// These checks detect typing errors; they do not establish government registration.
export const normalizeIdentity = value => typeof value === 'string' ? value.trim().normalize('NFC').toUpperCase() : '';
export const normalizeRfc = value => normalizeIdentity(value).replace(/\s/g, '');
const stateNames = ['Aguascalientes', 'Baja California', 'Baja California Sur', 'Campeche', 'Chiapas', 'Chihuahua', 'Ciudad de México', 'Coahuila', 'Colima', 'Durango', 'Estado de México', 'Guanajuato', 'Guerrero', 'Hidalgo', 'Jalisco', 'Michoacán', 'Morelos', 'Nayarit', 'Nuevo León', 'Oaxaca', 'Puebla', 'Querétaro', 'Quintana Roo', 'San Luis Potosí', 'Sinaloa', 'Sonora', 'Tabasco', 'Tamaulipas', 'Tlaxcala', 'Veracruz', 'Yucatán', 'Zacatecas', 'Coahuila de Zaragoza', 'Michoacán de Ocampo', 'Veracruz de Ignacio de la Llave', 'Distrito Federal', 'México'];
const stateKey = value => normalizeIdentity(value).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const stateKeys = new Set([...stateNames.map(stateKey), ...'AGU BCN BCS CAM CHP CHH CDMX CMX COA COL DUR MEX GUA GRO HID JAL MIC MOR NAY NLE OAX PUE QUE ROO SLP SIN SON TAB TAM TLA VER YUC ZAC'.split(' ')]);
const subdivisionCodes = 'AGU BCN BCS CAM CHP CHH CMX COA COL DUR MEX GUA GRO HID JAL MIC MOR NAY NLE OAX PUE QUE ROO SLP SIN SON TAB TAM TLA VER YUC ZAC'.split(' ');
const subdivisions = new Map(stateNames.slice(0, 32).map((name, index) => [stateKey(name), subdivisionCodes[index]]));
for (const code of subdivisionCodes) subdivisions.set(code, code);
for (const [name, code] of [['Coahuila de Zaragoza', 'COA'], ['Michoacán de Ocampo', 'MIC'], ['Veracruz de Ignacio de la Llave', 'VER'], ['Distrito Federal', 'CMX'], ['México', 'MEX'], ['CDMX', 'CMX']]) subdivisions.set(stateKey(name), code);
export const mexicanStateCode = value => subdivisions.get(stateKey(value)) ?? null;

export function isCalendarDate(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function isPersonalRfc(value) {
  const rfc = normalizeRfc(value);
  if (!/^[A-ZÑ&]{4}\d{6}[A-Z0-9]{2}[0-9A]$/.test(rfc) || /^(XAXX|XEXX)010101000$/.test(rfc)) return false;
  const year = Number(rfc.slice(4, 6));
  if (![1900 + year, 2000 + year].some(fullYear => isCalendarDate(`${fullYear}-${rfc.slice(6, 8)}-${rfc.slice(8, 10)}`))) return false;
  const alphabet = '0123456789ABCDEFGHIJKLMN&OPQRSTUVWXYZ Ñ';
  const sum = [...rfc.slice(0, 12)].reduce((total, char, index) => total + alphabet.indexOf(char) * (13 - index), 0);
  const digit = 11 - sum % 11;
  return rfc[12] === (digit === 11 ? '0' : digit === 10 ? 'A' : String(digit));
}

export function curpBirthDate(value) {
  const curp = normalizeIdentity(value);
  if (curp.length !== 18) return null;
  const year = (/\d/.test(curp[16]) ? 1900 : 2000) + Number(curp.slice(4, 6));
  const date = `${year}-${curp.slice(6, 8)}-${curp.slice(8, 10)}`;
  return isCalendarDate(date) ? date : null;
}

export function isValidCurp(value) {
  const curp = normalizeIdentity(value);
  if (!/^[A-Z][AEIOUX][A-Z]{2}\d{6}[HM](?:AS|BC|BS|CC|CL|CM|CS|CH|DF|DG|GT|GR|HG|JC|MC|MN|MS|NT|NL|OC|PL|QT|QR|SP|SL|SR|TC|TS|TL|VZ|YN|ZS|NE)[B-DF-HJ-NP-TV-Z]{3}[A-Z0-9]\d$/.test(curp) || !curpBirthDate(curp)) return false;
  const alphabet = '0123456789ABCDEFGHIJKLMNÑOPQRSTUVWXYZ';
  const sum = [...curp.slice(0, 17)].reduce((total, char, index) => total + alphabet.indexOf(char) * (18 - index), 0);
  return Number(curp[17]) === (10 - sum % 10) % 10;
}

export function financialProfileIssues(value, { curp, now = new Date() } = {}) {
  const data = value || {};
  const issues = {};
  const date = data.birthDate;
  const adult = new Date(Date.UTC(now.getUTCFullYear() - 18, now.getUTCMonth(), now.getUTCDate()));
  if (!isCalendarDate(date)) issues.birthDate = 'Selecciona una fecha de nacimiento válida.';
  else if (date < '1900-01-01' || new Date(`${date}T00:00:00Z`) > adult) issues.birthDate = 'Debes tener al menos 18 años. Revisa tu fecha de nacimiento.';
  const rfc = normalizeRfc(data.rfc);
  if (!isPersonalRfc(rfc)) issues.rfc = 'Copia tu RFC personal completo de tu constancia del SAT: 13 caracteres, incluida la homoclave. Revisa que no haya letras o números equivocados.';
  else if (isCalendarDate(date) && rfc.slice(4, 10) !== date.replace(/-/g, '').slice(2)) issues.rfc = 'La fecha de nacimiento de tu RFC no coincide con la que seleccionaste. Revisa ambos datos en tus documentos.';
  if (curp !== undefined) {
    if (!isValidCurp(curp)) issues.curp = 'La CURP no es válida. Copia sus 18 caracteres tal como aparecen en tu documento oficial.';
    else if (isCalendarDate(date) && curpBirthDate(curp) !== date) issues.birthDate = 'La fecha de nacimiento no coincide con tu CURP. Revisa la fecha seleccionada y tu documento.';
  }
  if (typeof data.addressLine1 !== 'string' || data.addressLine1.trim().length < 3 || data.addressLine1.trim().length > 200 || !/[\p{L}]/u.test(data.addressLine1)) issues.addressLine1 = 'Escribe la calle y el número de tu domicilio. Si no tiene número, escribe S/N.';
  if (data.addressLine2 != null && (typeof data.addressLine2 !== 'string' || data.addressLine2.trim().length > 200)) issues.addressLine2 = 'La colonia y el interior deben tener como máximo 200 caracteres.';
  if (!stateKeys.has(stateKey(data.state))) issues.state = 'Selecciona un estado de México para tu domicilio.';
  if (typeof data.postalCode !== 'string' || !/^\d{5}$/.test(data.postalCode.trim()) || data.postalCode.trim() === '00000') issues.postalCode = 'Escribe los 5 números del código postal de tu domicilio.';
  return issues;
}
