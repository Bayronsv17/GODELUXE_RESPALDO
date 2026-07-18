/* eslint-env node */
'use strict';

const ISO_TIMESTAMP_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const WALLET_TRIPS_CURSOR_V1 = 'walletTripsCursor:v1';
const WALLET_TRIPS_CURSOR_V2 = 'walletTripsCursor:v2';

const createValidationError = (message, code = 'INVALID_DATE_RANGE') => {
    const error = new Error(message);
    error.statusCode = 400;
    error.code = code;
    return error;
};

const isLeapYear = (year) => year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);

const daysInMonth = (year, month) => {
    if (month === 2) return isLeapYear(year) ? 29 : 28;
    return [4, 6, 9, 11].includes(month) ? 30 : 31;
};

const parseIsoTimestamp = (value, fieldName) => {
    if (typeof value !== 'string') {
        throw createValidationError(`${fieldName} debe ser una fecha ISO 8601 valida`);
    }

    const match = ISO_TIMESTAMP_RE.exec(value.trim());
    if (!match) {
        throw createValidationError(`${fieldName} debe ser una fecha ISO 8601 con zona horaria`);
    }

    const [, rawYear, rawMonth, rawDay, rawHour, rawMinute, rawSecond, , rawZone] = match;
    const year = Number(rawYear);
    const month = Number(rawMonth);
    const day = Number(rawDay);
    const hour = Number(rawHour);
    const minute = Number(rawMinute);
    const second = Number(rawSecond);

    const zoneHours = rawZone === 'Z' ? 0 : Number(rawZone.slice(1, 3));
    const zoneMinutes = rawZone === 'Z' ? 0 : Number(rawZone.slice(4, 6));
    const validCalendarDate = month >= 1
        && month <= 12
        && day >= 1
        && day <= daysInMonth(year, month);
    const validTime = hour <= 23 && minute <= 59 && second <= 59;
    const validZone = zoneHours <= 14 && zoneMinutes <= 59 && (zoneHours !== 14 || zoneMinutes === 0);
    const epochMs = Date.parse(value);

    if (!validCalendarDate || !validTime || !validZone || !Number.isFinite(epochMs)) {
        throw createValidationError(`${fieldName} debe ser una fecha ISO 8601 valida`);
    }

    return {
        // Order.createdAt values are UTC ISO strings. Normalizing offsets keeps
        // DynamoDB's lexicographic String range comparison chronological.
        value: new Date(epochMs).toISOString(),
        epochMs,
        calendarDayMs: Date.UTC(year, month - 1, day),
    };
};

const parsePerformanceDateRange = (fromDate, toDate, maxCalendarDays = 32) => {
    const from = parseIsoTimestamp(fromDate, 'fromDate');
    const to = parseIsoTimestamp(toDate, 'toDate');

    if (to.epochMs < from.epochMs) {
        throw createValidationError('toDate debe ser igual o posterior a fromDate');
    }

    const inclusiveCalendarDays = Math.floor((to.calendarDayMs - from.calendarDayMs) / DAY_MS) + 1;
    if (inclusiveCalendarDays < 1 || inclusiveCalendarDays > maxCalendarDays) {
        throw createValidationError(`El rango no puede exceder ${maxCalendarDays} dias calendario`);
    }

    return {
        fromDate: from.value,
        toDate: to.value,
        inclusiveCalendarDays,
    };
};

const parseOptionalTripDateRange = (fromDate, toDate) => {
    const from = fromDate ? parseIsoTimestamp(fromDate, 'fromDate') : null;
    const to = toDate ? parseIsoTimestamp(toDate, 'toDate') : null;

    if (from && to && to.epochMs < from.epochMs) {
        throw createValidationError('toDate debe ser igual o posterior a fromDate');
    }

    return {
        fromDate: from?.value,
        toDate: to?.value,
    };
};

const getWalletTripsOrderKey = (order) => {
    if (!order || typeof order.id !== 'string' || typeof order.carId !== 'string' || typeof order.createdAt !== 'string') {
        return null;
    }
    return { id: order.id, carId: order.carId, createdAt: order.createdAt };
};

const validateWalletTripsOrderKey = (key, carId) => {
    const normalized = getWalletTripsOrderKey(key);
    if (!normalized || normalized.carId !== carId) {
        throw createValidationError('nextToken no corresponde al historial solicitado', 'INVALID_CURSOR');
    }
    return normalized;
};

const decodeCursorPayload = (nextToken) => {
    try {
        return JSON.parse(Buffer.from(nextToken, 'base64').toString('utf8'));
    } catch {
        throw createValidationError('nextToken no es un cursor valido', 'INVALID_CURSOR');
    }
};

const decodeWalletTripsCursor = (nextToken, carId) => {
    if (!nextToken) return { exclusiveStartKey: undefined, bufferedItems: [] };
    const decoded = decodeCursorPayload(nextToken);

    if (decoded?.marker === WALLET_TRIPS_CURSOR_V2) {
        return {
            exclusiveStartKey: validateWalletTripsOrderKey(decoded.key, carId),
            bufferedItems: [],
        };
    }

    if (decoded?.marker === WALLET_TRIPS_CURSOR_V1) {
        const exclusiveStartKey = decoded.exclusiveStartKey
            ? validateWalletTripsOrderKey(decoded.exclusiveStartKey, carId)
            : undefined;
        const bufferedItems = Array.isArray(decoded.bufferedItems)
            ? decoded.bufferedItems.filter(item => (
                item?.status === 'COMPLETED'
                && getWalletTripsOrderKey(item)?.carId === carId
            ))
            : [];
        return { exclusiveStartKey, bufferedItems };
    }

    // Before v1, Wallet emitted the DynamoDB LastEvaluatedKey directly.
    return {
        exclusiveStartKey: validateWalletTripsOrderKey(decoded, carId),
        bufferedItems: [],
    };
};

const encodeWalletTripsCursor = (lastReturnedOrder) => {
    const key = getWalletTripsOrderKey(lastReturnedOrder);
    if (!key) return null;
    return Buffer.from(JSON.stringify({
        marker: WALLET_TRIPS_CURSOR_V2,
        key,
    }), 'utf8').toString('base64');
};

const getSafeTripsLimit = (limit) => {
    const parsed = Number.parseInt(String(limit ?? ''), 10);
    return Number.isFinite(parsed) ? Math.max(1, Math.min(50, parsed)) : 20;
};

const asCents = (value) => {
    if (value === null || value === undefined || value === '') return null;
    const numeric = Number(value);
    return Number.isFinite(numeric) ? Math.round(numeric) : null;
};

const getValidSettlement = (movementById, orderId) => {
    const movement = movementById.get(`settle:${orderId}`);
    if (!movement) return null;

    const grossCents = asCents(movement.grossCents);
    const platformFeeCents = asCents(movement.platformFeeCents);
    const netCents = asCents(movement.netCents);
    if (grossCents === null || platformFeeCents === null || netCents === null) return null;

    return { movement, grossCents, platformFeeCents, netCents };
};

const normalizeCurrency = (value) => {
    const currency = typeof value === 'string' ? value.trim().toUpperCase() : '';
    return /^[A-Z]{3}$/.test(currency) ? currency : null;
};

const roundDistance = (value) => Math.round(value * 1000) / 1000;

const buildPerformanceSummary = (orders, movementById) => {
    const completedOrders = Array.isArray(orders) ? orders : [];
    const movements = movementById instanceof Map ? movementById : new Map();
    let movementCurrency = null;
    let orderCurrency = null;
    let netEarningsCents = 0;
    let settledTrips = 0;
    let distanceTrips = 0;
    let totalDistanceKm = 0;
    let distanceCoveredNetCents = 0;
    let ratedTrips = 0;
    let ratingTotal = 0;

    for (const order of completedOrders) {
        const settlement = getValidSettlement(movements, order?.id);
        if (settlement) {
            settledTrips += 1;
            netEarningsCents += settlement.netCents;
            movementCurrency ||= normalizeCurrency(settlement.movement.currency);

            const distanceKm = Number(order?.distance);
            if (Number.isFinite(distanceKm) && distanceKm > 0) {
                distanceTrips += 1;
                totalDistanceKm += distanceKm;
                distanceCoveredNetCents += settlement.netCents;
            }
        }

        orderCurrency ||= normalizeCurrency(order?.currency);
        const rating = Number(order?.providerRating);
        if (Number.isFinite(rating) && rating >= 1 && rating <= 5) {
            ratedTrips += 1;
            ratingTotal += rating;
        }
    }

    const coveredDistanceKm = totalDistanceKm;

    return {
        currency: movementCurrency || orderCurrency || 'MXN',
        netEarningsCents,
        completedTrips: completedOrders.length,
        settledTrips,
        averageNetPerSettledTripCents: settledTrips > 0
            ? Math.round(netEarningsCents / settledTrips)
            : null,
        totalDistanceKm: roundDistance(coveredDistanceKm),
        distanceTrips,
        netPerKmCents: coveredDistanceKm > 0
            ? Math.round(distanceCoveredNetCents / coveredDistanceKm)
            : null,
        averageRating: ratedTrips > 0
            ? Math.round((ratingTotal / ratedTrips) * 100) / 100
            : null,
        ratedTrips,
    };
};

const addFinancialData = (orders, movementById) => (orders || []).map((order) => {
    const settlement = getValidSettlement(movementById, order?.id);
    if (!settlement) {
        return { ...order, financial: { status: 'MISSING' } };
    }

    return {
        ...order,
        financial: {
            grossCents: settlement.grossCents,
            platformFeeCents: settlement.platformFeeCents,
            netCents: settlement.netCents,
            status: 'SETTLED',
        },
    };
});

module.exports = {
    addFinancialData,
    buildPerformanceSummary,
    createValidationError,
    decodeWalletTripsCursor,
    encodeWalletTripsCursor,
    getSafeTripsLimit,
    getWalletTripsOrderKey,
    parseIsoTimestamp,
    parseOptionalTripDateRange,
    parsePerformanceDateRange,
};
