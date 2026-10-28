export function normalizeIdentity(value: unknown): string;
export function normalizeRfc(value: unknown): string;
export function mexicanStateCode(value: unknown): string | null;
export function isCalendarDate(value: unknown): boolean;
export function isPersonalRfc(value: unknown): boolean;
export function curpBirthDate(value: unknown): string | null;
export function isValidCurp(value: unknown): boolean;
export function financialProfileIssues(value: unknown, context?: { curp?: string; now?: Date }): Partial<Record<'birthDate' | 'rfc' | 'curp' | 'addressLine1' | 'addressLine2' | 'state' | 'postalCode', string>>;
