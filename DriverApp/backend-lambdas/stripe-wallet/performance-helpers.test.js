/* eslint-env node */
'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {
    addFinancialData,
    buildPerformanceSummary,
    decodeWalletTripsCursor,
    encodeWalletTripsCursor,
    getSafeTripsLimit,
    parseOptionalTripDateRange,
    parsePerformanceDateRange,
} = require('./performance-helpers');

const encodeLegacyCursor = (payload) => Buffer.from(JSON.stringify(payload), 'utf8').toString('base64');

test('performance ranges are inclusive and allow at most 32 calendar days', () => {
    const range = parsePerformanceDateRange(
        '2026-01-01T00:00:00.000-07:00',
        '2026-02-01T23:59:59.999-07:00',
    );
    assert.equal(range.inclusiveCalendarDays, 32);

    assert.throws(
        () => parsePerformanceDateRange(
            '2026-01-01T00:00:00.000Z',
            '2026-02-02T00:00:00.000Z',
        ),
        error => error.statusCode === 400 && error.code === 'INVALID_DATE_RANGE',
    );
});

test('performance range validation handles DST offsets, leap days, and invalid input', () => {
    const dstRange = parsePerformanceDateRange(
        '2026-03-08T00:00:00.000-08:00',
        '2026-03-14T23:59:59.999-07:00',
    );
    assert.equal(dstRange.inclusiveCalendarDays, 7);
    assert.equal(dstRange.fromDate, '2026-03-08T08:00:00.000Z');
    assert.equal(dstRange.toDate, '2026-03-15T06:59:59.999Z');

    assert.equal(parsePerformanceDateRange(
        '2028-02-29T00:00:00.000Z',
        '2028-02-29T23:59:59.999Z',
    ).inclusiveCalendarDays, 1);

    for (const [fromDate, toDate] of [
        [undefined, '2026-01-01T00:00:00.000Z'],
        ['2026-02-30T00:00:00.000Z', '2026-03-01T00:00:00.000Z'],
        ['2026-01-02T00:00:00.000Z', '2026-01-01T00:00:00.000Z'],
        ['2026-01-01', '2026-01-02'],
    ]) {
        assert.throws(() => parsePerformanceDateRange(fromDate, toDate));
    }
});

test('optional trip bounds accept either side and reject reversed bounds', () => {
    assert.deepEqual(
        parseOptionalTripDateRange(undefined, '2026-01-31T23:59:59.999Z'),
        { fromDate: undefined, toDate: '2026-01-31T23:59:59.999Z' },
    );
    assert.throws(() => parseOptionalTripDateRange(
        '2026-02-01T00:00:00.000Z',
        '2026-01-31T23:59:59.999Z',
    ));
});

test('wallet trip cursors emit v2 key-only payloads and accept legacy key tokens', () => {
    const key = { id: 'order-1', carId: 'car-1', createdAt: '2026-07-15T12:00:00.000Z' };
    const token = encodeWalletTripsCursor({ ...key, passengerUsername: 'not-in-cursor' });
    const payload = JSON.parse(Buffer.from(token, 'base64').toString('utf8'));
    assert.deepEqual(payload, { marker: 'walletTripsCursor:v2', key });
    assert.deepEqual(decodeWalletTripsCursor(token, 'car-1'), {
        exclusiveStartKey: key,
        bufferedItems: [],
    });

    const legacyToken = encodeLegacyCursor(key);
    assert.deepEqual(decodeWalletTripsCursor(legacyToken, 'car-1').exclusiveStartKey, key);
});

test('wallet trip cursors accept v1 buffers but reject malformed or cross-car tokens', () => {
    const key = { id: 'order-3', carId: 'car-1', createdAt: '2026-07-13T12:00:00.000Z' };
    const buffered = { id: 'order-2', carId: 'car-1', createdAt: '2026-07-14T12:00:00.000Z', status: 'COMPLETED' };
    const token = encodeLegacyCursor({
        marker: 'walletTripsCursor:v1',
        exclusiveStartKey: key,
        bufferedItems: [buffered, { ...buffered, id: 'ignored', status: 'CANCELLED' }],
    });
    assert.deepEqual(decodeWalletTripsCursor(token, 'car-1'), {
        exclusiveStartKey: key,
        bufferedItems: [buffered],
    });

    assert.throws(
        () => decodeWalletTripsCursor(token, 'car-2'),
        error => error.statusCode === 400 && error.code === 'INVALID_CURSOR',
    );
    assert.throws(() => decodeWalletTripsCursor('not-base64-json', 'car-1'));
});

test('wallet trip limits are capped from 1 through 50', () => {
    assert.equal(getSafeTripsLimit(undefined), 20);
    assert.equal(getSafeTripsLimit(0), 1);
    assert.equal(getSafeTripsLimit(-8), 1);
    assert.equal(getSafeTripsLimit(10), 10);
    assert.equal(getSafeTripsLimit(500), 50);
});

test('empty performance summary uses zero counts and null denominator metrics', () => {
    assert.deepEqual(buildPerformanceSummary([], new Map()), {
        currency: 'MXN',
        netEarningsCents: 0,
        completedTrips: 0,
        settledTrips: 0,
        averageNetPerSettledTripCents: null,
        totalDistanceKm: 0,
        distanceTrips: 0,
        netPerKmCents: null,
        averageRating: null,
        ratedTrips: 0,
    });
});

test('summary never estimates missing settlements and aligns net per km coverage', () => {
    const orders = [
        { id: 'one', currency: 'usd', distance: 10, providerRating: 5 },
        { id: 'two', currency: 'usd', distance: 5, providerRating: 4 },
        { id: 'three', currency: 'usd', distance: null, providerRating: 8 },
    ];
    const movements = new Map([
        ['settle:one', {
            id: 'settle:one', currency: 'mxn', grossCents: 1000, platformFeeCents: 100, netCents: 900,
        }],
        ['settle:three', {
            id: 'settle:three', currency: 'mxn', grossCents: 400, platformFeeCents: 100, netCents: 300,
        }],
    ]);

    assert.deepEqual(buildPerformanceSummary(orders, movements), {
        currency: 'MXN',
        netEarningsCents: 1200,
        completedTrips: 3,
        settledTrips: 2,
        averageNetPerSettledTripCents: 600,
        totalDistanceKm: 10,
        distanceTrips: 1,
        netPerKmCents: 90,
        averageRating: 4.5,
        ratedTrips: 2,
    });
});

test('financial augmentation exposes actual cents or an explicit missing state', () => {
    const orders = [{ id: 'one' }, { id: 'two' }, { id: 'corrupt' }];
    const movements = new Map([
        ['settle:one', {
            id: 'settle:one', grossCents: 1000.2, platformFeeCents: 120, netCents: 880.2,
        }],
        ['settle:corrupt', {
            id: 'settle:corrupt', grossCents: null, platformFeeCents: 120, netCents: 880,
        }],
    ]);

    assert.deepEqual(addFinancialData(orders, movements).map(item => item.financial), [
        { grossCents: 1000, platformFeeCents: 120, netCents: 880, status: 'SETTLED' },
        { status: 'MISSING' },
        { status: 'MISSING' },
    ]);
});
