import { cancellationFromOrder, PassengerCancellationReconciler } from './reconciliation/passenger-cancellation.js';
import { createHash } from 'node:crypto';
import { withinPickupRadius } from './pickup-radius.js';
import { badRequest, conflict, forbidden, notFound, unavailable } from './errors.js';
import { assertTransitionAllowed } from './state-machine.js';
import { hashSessionToken, sessionResponse } from './session.js';
import { isPendingOfferFresh, normalizeServiceType, readyPaymentChannel } from './push/order-offer.js';
import {
  buildClaimPlan, buildDeclinePlan, buildDriverCarProvisionPlan, buildDriverOnboardingPlan, buildDriverProfilePlan, buildPassengerFeedbackPlan, buildRuntimePlan, buildSOSAlertPlan, buildTransitionPlan,
} from './transaction-plans.js';
import { isFinancialOrderEligible } from './financial/cutover.js';
import { parseFinancialProfile, STRIPE_AGREEMENT_VERSION } from './stripe/driver-verification.js';

const ACTIVE = new Set(['ACCEPTED', 'ARRIVED', 'IN_PROGRESS']);
const BACKUP_TERMS_VERSION = 'driver-backup-v1';
const safeBalanceComponent = (balance, canonical, legacy) => {
  const value = balance?.[canonical] ?? (legacy ? balance?.[legacy] : undefined) ?? 0;
  return Number.isSafeInteger(value) && value >= 0 ? value : null;
};
const balanceNetCents = balance => {
  const available = safeBalanceComponent(balance, 'availableCents', 'saldoTarjetaCents');
  const reserved = safeBalanceComponent(balance, 'reservedPayoutCents');
  const cashDue = safeBalanceComponent(balance, 'cashCommissionDueCents', 'comisionEfectivoPendienteCents');
  return available === null || reserved === null || cashDue === null ? null : available + reserved - cashDue;
};
const financialSetupReady = provider => (provider?.stripeAccountStatus === 'ACTIVE' || Boolean(provider?.stripeExternalAccountLast4))
  && (provider?.stripePayoutsEnabled === true || Boolean(provider?.stripeExternalAccountLast4))
  && provider?.stripeBackupMethodStatus === 'ACTIVE';
const assertFinancialSetup = provider => {
  if (!financialSetupReady(provider)) {
    throw conflict('DRIVER_FINANCIAL_SETUP_REQUIRED', 'Connect a bank account and backup card before accepting trips');
  }
};
const assertProviderApproved = provider => {
  if (!provider) throw notFound('PROVIDER_NOT_FOUND', 'Driver provider profile was not found');
  if (provider.status !== 'APPROVED' || provider.isBlocked === true) {
    throw forbidden('DRIVER_NOT_APPROVED', 'Driver is not approved for this operation');
  }
};
const assertCarOwned = (car, driverSub) => {
  if (!car) throw notFound('CAR_NOT_FOUND', 'Vehicle was not found');
  if (car.userId !== driverSub) throw forbidden('CAR_NOT_OWNED', 'Vehicle does not belong to the authenticated driver');
};
const sameOperation = (record, operation) => record?.operation === operation;
const nextTimestamp = (clock, ...observedTimestamps) => {
  let nextMs = clock().getTime();
  for (const value of observedTimestamps) {
    const observedMs = typeof value === 'string' ? Date.parse(value) : Number.NaN;
    if (Number.isFinite(observedMs) && nextMs <= observedMs) nextMs = observedMs + 1;
  }
  return new Date(nextMs).toISOString();
};
const passengerOwnsOrder = (passenger, order) => {
  if (!order || typeof order.userId !== 'string') return false;
  return order.userId === passenger?.sub
    || Boolean(passenger?.username) && order.userId === passenger.username;
};
const normalizedRatingSummary = summary => {
  const ratingCount = Number.isSafeInteger(summary?.ratingCount) && summary.ratingCount >= 0
    ? summary.ratingCount
    : 0;
  const ratingTotal = Number.isSafeInteger(summary?.ratingTotal) && summary.ratingTotal >= ratingCount
    ? summary.ratingTotal
    : 0;
  if (!ratingCount || ratingTotal > ratingCount * 5) return { rating: null, ratingCount: 0 };
  return { rating: Math.round((ratingTotal / ratingCount + Number.EPSILON) * 100) / 100, ratingCount };
};

export class DriverService {
  constructor({ repository, nearbyRepository, messagePublisher, stripeConnect, documents, tables, declineTtlSeconds = 300, offerTtlSeconds = 60, cashDebtLimitCents = 50000, financialLedgerCutoverAt = null, clock = () => new Date() }) {
    this.repository = repository;
    this.nearbyRepository = nearbyRepository;
    this.messagePublisher = messagePublisher;
    this.stripeConnect = stripeConnect;
    this.documents = documents;
    this.tables = tables;
    this.declineTtlSeconds = declineTtlSeconds;
    this.offerTtlSeconds = offerTtlSeconds;
    this.cashDebtLimitCents = cashDebtLimitCents;
    this.financialLedgerCutoverAt = financialLedgerCutoverAt;
    this.clock = clock;
  }

  async listNearbyDrivers(query) {
    const candidates = this.nearbyRepository
      ? await this.nearbyRepository.listNearbyDrivers(query)
      : await this.repository.listActiveCars(query);
    const resolved = await Promise.all((candidates ?? []).map(async candidate => {
      if (!candidate?.id) return null;
      try {
        const car = await this.repository.getCar(candidate.id);
        if (!car || car.isActive !== true || car.orderID || car.userId !== candidate.userId) return null;
        const provider = await this.repository.getProvider(car.userId);
        if (!provider || provider.status !== 'APPROVED' || provider.isBlocked === true) return null;
        return { car, provider };
      } catch {
        return null;
      }
    }));
    const drivers = [];
    for (const entry of resolved) {
      if (!entry) continue;
      const { car, provider } = entry;
      if (!car?.id || !Number.isFinite(car.latitude) || !Number.isFinite(car.longitude)) continue;
      drivers.push({
        id: car.id,
        lat: car.latitude,
        lng: car.longitude,
        heading: Number.isFinite(car.heading) ? car.heading : 0,
        // This endpoint is public for the passenger map. Never expose the
        // stable Cognito subject when a profile has no display name.
        name: provider.username ?? provider.name ?? car.id,
        rating: Number.isFinite(provider?.rating) ? provider.rating : null,
        vehicle: {
          model: provider?.vehicleModel ?? null,
          color: provider?.autoColor ?? provider?.vehicleColor ?? null,
          plate: provider?.vehiclePlate ?? null,
        },
        type: provider?.vehicleTier ?? car.type ?? null,
      });
    }
    return { success: true, drivers, total: drivers.length };
  }

  async replay(driverSub, key, operation) {
    const record = await this.repository.getIdempotency(driverSub, key);
    if (!record) return null;
    if (!sameOperation(record, operation)) throw conflict('IDEMPOTENCY_KEY_REUSED', 'Idempotency key was already used by another operation');
    return { ...record.result, replayed: true };
  }

  async executeIdempotent(driverSub, key, operation, makePlan) {
    const replay = await this.replay(driverSub, key, operation);
    if (replay) return replay;
    const plan = await makePlan();
    try {
      await this.repository.executeTransaction(plan);
      return { ...plan.result, replayed: false };
    } catch (error) {
      if (error?.code !== 'TRANSACTION_CONFLICT') throw error;
      const afterConflict = await this.replay(driverSub, key, operation);
      if (afterConflict) return afterConflict;
      throw conflict('TRIP_CONFLICT', 'The authoritative state changed before this operation could commit');
    }
  }

  async listOffers(driverSub, query) {
    const [provider, car, lock, balance] = await Promise.all([
      this.repository.getProvider(driverSub),
      this.repository.getCar(query.carId),
      this.repository.getDriverLock(driverSub),
      this.repository.getDriverBalance(driverSub),
    ]);
    assertProviderApproved(provider);
    assertFinancialSetup(provider);
    assertCarOwned(car, driverSub);
    if (!car.isActive || car.orderID || lock) {
      throw conflict('DRIVER_NOT_AVAILABLE', 'Driver already has an assignment or is not available');
    }
    const carTier = normalizeServiceType(car.type);
    const requestedTier = query.vehicleTier ? normalizeServiceType(query.vehicleTier) : null;
    if (!carTier) throw conflict('CAR_SERVICE_TIER_INVALID', 'Driver vehicle has an unsupported service tier');
    if (query.vehicleTier && requestedTier !== carTier) {
      throw forbidden('SERVICE_TIER_OVERRIDE_BLOCKED', 'Offers must use the authenticated driver vehicle tier');
    }
    return this.repository.listOffers(driverSub, {
      ...query,
      lat: car.latitude,
      lng: car.longitude,
      vehicleTier: carTier,
      cutoverAt: this.financialLedgerCutoverAt,
      now: this.clock().toISOString(),
      offerTtlSeconds: this.offerTtlSeconds,
      cashTripsAllowed: balanceNetCents(balance) !== null && balanceNetCents(balance) > -this.cashDebtLimitCents,
    });
  }

  async reconcileCancelledAssignment(driverSub, carId) {
    const car = await this.repository.getCar(carId);
    assertCarOwned(car, driverSub);
    const lock = await this.repository.getDriverLock(driverSub);
    const orderId = car.orderID ?? lock?.orderId;
    if (!orderId || (lock && (lock.carId !== car.id || lock.orderId !== orderId))) return;
    const order = await this.repository.getOrder(orderId);
    if (order?.carId !== car.id) return;
    const cancellation = cancellationFromOrder(order);
    if (!cancellation) return;
    await new PassengerCancellationReconciler({
      repository: this.repository, tables: this.tables, clock: this.clock,
    }).reconcile(cancellation);
  }

  async getActiveTrip(driverSub, carId) {
    await this.reconcileCancelledAssignment(driverSub, carId);
    const car = await this.repository.getCar(carId);
    assertCarOwned(car, driverSub);
    const lock = await this.repository.getDriverLock(driverSub);
    if (!lock && !car.orderID) return { order: null, car };
    if (!lock || !car.orderID || lock.orderId !== car.orderID || lock.carId !== car.id) {
      throw conflict('ACTIVE_TRIP_INTEGRITY_ERROR', 'Driver lock and vehicle do not describe the same active trip');
    }
    const order = await this.repository.getOrder(lock.orderId);
    if (!order || order.carId !== car.id || !ACTIVE.has(order.status)) {
      throw conflict('ACTIVE_TRIP_INTEGRITY_ERROR', 'Driver lock, vehicle and order do not describe the same active trip');
    }
    return { order, car };
  }

  async provisionDriverCar(driverSub, input) {
    const provider = await this.repository.getProvider(driverSub);
    assertProviderApproved(provider);
    const vehicleTier = normalizeServiceType(input.vehicleTier);
    if (!vehicleTier) throw badRequest('INVALID_VEHICLE_TIER', 'Driver vehicle has an unsupported vehicle tier');
    const listExisting = () => this.repository.listCarsByDriver
      ? this.repository.listCarsByDriver(driverSub)
      : Promise.resolve([]);
    const existing = await listExisting();
    if (existing.length > 1) throw conflict('DUPLICATE_DRIVER_CARS', 'Multiple vehicles belong to the authenticated driver');
    if (existing[0]) {
      if (normalizeServiceType(existing[0].type) !== vehicleTier) {
        throw conflict('CAR_SERVICE_TIER_MISMATCH', 'Existing vehicle tier does not match the approved driver profile');
      }
      return { car: existing[0], carId: existing[0].id, created: false, updatedAt: existing[0].updatedAt ?? this.clock().toISOString(), replayed: false };
    }
    try {
      return await this.executeIdempotent(driverSub, input.idempotencyKey, 'PROVISION_DRIVER_CAR', async () => buildDriverCarProvisionPlan({
        tables: this.tables,
        driverSub,
        provider,
        vehicleTier,
        latitude: input.latitude,
        longitude: input.longitude,
        idempotencyKey: input.idempotencyKey,
        now: nextTimestamp(this.clock),
      }));
    } catch (error) {
      if (error?.code !== 'TRIP_CONFLICT') throw error;
      const recovered = await listExisting();
      if (recovered.length === 1) return { car: recovered[0], carId: recovered[0].id, created: false, updatedAt: recovered[0].updatedAt ?? this.clock().toISOString(), replayed: true };
      throw error;
    }
  }

  async completeDriverOnboarding(driverSub, identity, input) {
    const profile = await this.repository.getDriverProfile(driverSub);
    if (!profile || profile.userId !== driverSub) {
      throw conflict('DRIVER_PROFILE_REQUIRED', 'Private driver profile must be saved before onboarding');
    }
    parseFinancialProfile(profile.financialProfile, { curp: profile.curp });
    if (['firstName', 'lastName', 'phone', 'city', 'curp'].some(field => typeof profile[field] !== 'string' || !profile[field].trim())) {
      throw conflict('DRIVER_PROFILE_REQUIRED', 'Completa tus datos personales antes de enviar el registro.');
    }
    if (profile.stripeAgreementAcceptance?.version !== STRIPE_AGREEMENT_VERSION || !profile.stripeAgreementAcceptance?.ip || !profile.stripeAgreementAcceptance?.date) {
      throw conflict('STRIPE_AGREEMENT_REQUIRED', 'Acepta las condiciones para activar los depósitos.');
    }
    const tokenEmail = identity?.email;
    if (tokenEmail && tokenEmail !== input.email) {
      throw forbidden('EMAIL_IDENTITY_MISMATCH', 'Onboarding email does not match the authenticated identity');
    }
    const existingProvider = await this.repository.getProvider(driverSub);
    if (existingProvider?.userId && existingProvider.userId !== driverSub) {
      throw forbidden('PROVIDER_IDENTITY_MISMATCH', 'Provider belongs to another identity');
    }
    return this.executeIdempotent(
      driverSub,
      input.idempotencyKey,
      'COMPLETE_DRIVER_ONBOARDING',
      async () => buildDriverOnboardingPlan({
        tables: this.tables,
        driverSub,
        existingProvider,
        profile,
        email: tokenEmail ?? input.email,
        idempotencyKey: input.idempotencyKey,
        now: nextTimestamp(this.clock, profile.updatedAt, existingProvider?.updatedAt),
      }),
    );
  }

  async claimTrip(driverSub, orderId, input) {
    const result = await this.executeIdempotent(driverSub, input.idempotencyKey, 'CLAIM_TRIP', async () => {
      const [provider, car, order, lock, balance] = await Promise.all([
        this.repository.getProvider(driverSub), this.repository.getCar(input.carId),
        this.repository.getOrder(orderId), this.repository.getDriverLock(driverSub), this.repository.getDriverBalance(driverSub),
      ]);
      assertProviderApproved(provider);
      assertFinancialSetup(provider);
      assertCarOwned(car, driverSub);
      if (!order) throw notFound('ORDER_NOT_FOUND', 'Trip offer was not found');
      if (!isFinancialOrderEligible(order.createdAt, this.financialLedgerCutoverAt)) {
        throw conflict('ORDER_BEFORE_FINANCIAL_CUTOVER', 'Legacy sandbox trips cannot enter the canonical driver wallet');
      }
      const channel = readyPaymentChannel(order);
      if (!channel) throw conflict('ORDER_PAYMENT_UNRESOLVED', 'Trip payment method is not ready for assignment');
      if (channel === 'CASH' && (balanceNetCents(balance) === null || balanceNetCents(balance) <= -this.cashDebtLimitCents)) {
        throw conflict('CASH_TRIP_DEBT_LIMIT_REACHED', 'Cash trips are blocked until the driver debt returns below the configured limit');
      }
      if (order.status !== 'PENDING' || order.carId) throw conflict('ORDER_NOT_PENDING', 'Trip offer is no longer available');
      if (!isPendingOfferFresh(order, { now: this.clock().getTime(), ttlSeconds: this.offerTtlSeconds })) {
        throw conflict('ORDER_OFFER_EXPIRED', 'Trip offer has expired and cannot be accepted');
      }
      if (!car.isActive || car.orderID) throw conflict('CAR_NOT_AVAILABLE', 'Vehicle is not available');
      if (lock) throw conflict('DRIVER_ALREADY_HAS_ACTIVE_TRIP', 'Driver already has an active trip');
      if (!normalizeServiceType(order.type) || normalizeServiceType(order.type) !== normalizeServiceType(car.type)) {
        throw conflict('SERVICE_TIER_MISMATCH', 'Vehicle is not compatible with this trip');
      }
      if (!withinPickupRadius(car.latitude, car.longitude, order.originLatitude, order.originLongitude)) {
        throw conflict('PICKUP_OUTSIDE_SEARCH_RADIUS', 'El punto de recogida debe estar a un máximo de 10 km de tu ubicación');
      }
      return buildClaimPlan({
        tables: this.tables, driverSub, provider, car, order,
        balanceSnapshot: channel === 'CASH' ? balance : undefined,
        idempotencyKey: input.idempotencyKey,
        now: nextTimestamp(this.clock, car.updatedAt, order.updatedAt),
      });
    });
    return result;
  }

  async declineOffer(driverSub, orderId, input) {
    return this.executeIdempotent(driverSub, input.idempotencyKey, 'DECLINE_OFFER', async () => {
      const [provider, car, order] = await Promise.all([
        this.repository.getProvider(driverSub), this.repository.getCar(input.carId), this.repository.getOrder(orderId),
      ]);
      assertProviderApproved(provider); assertCarOwned(car, driverSub);
      if (!order || order.status !== 'PENDING' || order.carId) throw conflict('ORDER_NOT_PENDING', 'Trip offer is no longer available');
      const nowDate = this.clock();
      const ttl = Math.floor(nowDate.getTime() / 1000) + this.declineTtlSeconds;
      return buildDeclinePlan({ tables: this.tables, driverSub, orderId, carId: car.id, idempotencyKey: input.idempotencyKey, now: nowDate.toISOString(), ttl });
    });
  }

  async transitionTrip(driverSub, orderId, input) {
    const result = await this.executeIdempotent(driverSub, input.idempotencyKey, 'TRANSITION_TRIP', async () => {
      const [car, order, balance] = await Promise.all([
        this.repository.getCar(input.carId), this.repository.getOrder(orderId), this.repository.getDriverBalance(driverSub),
      ]);
      assertCarOwned(car, driverSub);
      if (!order) throw notFound('ORDER_NOT_FOUND', 'Trip was not found');
      if (order.carId !== car.id || car.orderID !== order.id) throw forbidden('TRIP_NOT_OWNED', 'Trip is not assigned to this driver and vehicle');
      assertTransitionAllowed(order.status, input.toStatus);
      return buildTransitionPlan({
        tables: this.tables, driverSub, car, order, balanceSnapshot: balance,
        financiallyEligible: isFinancialOrderEligible(order.createdAt, this.financialLedgerCutoverAt),
        toStatus: input.toStatus,
        reason: input.reason, idempotencyKey: input.idempotencyKey,
        now: nextTimestamp(this.clock, car.updatedAt, order.updatedAt),
      });
    });
    return result;
  }

  async updateAvailability(driverSub, input) {
    await this.reconcileCancelledAssignment(driverSub, input.carId);
    const result = await this.executeIdempotent(driverSub, input.idempotencyKey, 'UPDATE_AVAILABILITY', async () => {
      const [provider, car, lock] = await Promise.all([this.repository.getProvider(driverSub), this.repository.getCar(input.carId), this.repository.getDriverLock(driverSub)]);
      assertCarOwned(car, driverSub);
      if (input.isAvailable) {
        assertProviderApproved(provider);
        assertFinancialSetup(provider);
      }
      if (lock || car.orderID) throw conflict('ACTIVE_TRIP_EXISTS', 'Vehicle availability cannot change during an active trip');
      return buildRuntimePlan({
        tables: this.tables, driverSub, car, input, operation: 'UPDATE_AVAILABILITY',
        idempotencyKey: input.idempotencyKey, now: nextTimestamp(this.clock, car.updatedAt),
      });
    });
    return result;
  }

  async updateLocation(driverSub, input) {
    const result = await this.executeIdempotent(driverSub, input.idempotencyKey, 'UPDATE_LOCATION', async () => {
      const car = await this.repository.getCar(input.carId); assertCarOwned(car, driverSub);
      return buildRuntimePlan({
        tables: this.tables, driverSub, car, input, operation: 'UPDATE_LOCATION',
        idempotencyKey: input.idempotencyKey, now: nextTimestamp(this.clock, car.updatedAt),
      });
    });
    return { ...result, nearbyProjection: 'SYNCED' };
  }

  async createSOSAlert(driverSub, input) {
    return this.executeIdempotent(driverSub, input.idempotencyKey, 'CREATE_SOS_ALERT', async () => {
      const [provider, car] = await Promise.all([
        this.repository.getProvider(driverSub),
        this.repository.getCar(input.carId),
      ]);
      if (!provider) throw notFound('PROVIDER_NOT_FOUND', 'Driver provider profile was not found');
      assertCarOwned(car, driverSub);

      const orderId = input.orderId ?? car.orderID ?? null;
      const order = orderId ? await this.repository.getOrder(orderId) : null;
      if (orderId && !order) throw notFound('ORDER_NOT_FOUND', 'Trip was not found');
      if (order && order.carId !== car.id) {
        throw forbidden('TRIP_NOT_OWNED', 'Trip is not assigned to the authenticated driver vehicle');
      }

      return buildSOSAlertPlan({
        tables: this.tables,
        driverSub,
        provider,
        car,
        order,
        input,
        now: this.clock().toISOString(),
      });
    });
  }

  async sendMessage(driverSub, orderId, input, { bearerToken } = {}) {
    const replay = await this.replay(driverSub, input.idempotencyKey, 'SEND_MESSAGE');
    if (replay) return replay;
    const order = await this.repository.getOrder(orderId);
    if (!order?.carId) throw notFound('ORDER_NOT_FOUND', 'Trip was not found');
    const car = await this.repository.getCar(order.carId); assertCarOwned(car, driverSub);
    if (!ACTIVE.has(order.status)) throw conflict('CHAT_NOT_ACTIVE', 'Messages are only accepted for an active trip');
    if (!this.messagePublisher) throw new Error('MESSAGE_PUBLISHER_NOT_CONFIGURED');
    const now = this.clock().toISOString();
    const message = await this.messagePublisher.publish({
      id: input.clientMessageId ?? `${driverSub}#${input.idempotencyKey}`,
      orderId, senderId: driverSub, senderRole: 'DRIVER', content: input.content, iv: input.iv, createdAt: now,
    }, { bearerToken });
    await this.repository.recordIdempotency(driverSub, input.idempotencyKey, 'SEND_MESSAGE', message, now);
    return { ...message, replayed: false };
  }

  async listMessages(driverSub, orderId, query) {
    const order = await this.repository.getOrder(orderId);
    if (!order?.carId) throw notFound('ORDER_NOT_FOUND', 'Trip was not found');
    const car = await this.repository.getCar(order.carId);
    assertCarOwned(car, driverSub);
    return this.repository.listMessages(orderId, query);
  }

  async sendSupportMessage(driverSub, input, { bearerToken } = {}) {
    const replay = await this.replay(driverSub, input.idempotencyKey, 'SEND_SUPPORT_MESSAGE');
    if (replay) return replay;
    const provider = await this.repository.getProvider(driverSub);
    if (!provider) throw notFound('PROVIDER_NOT_FOUND', 'Driver provider profile was not found');
    if (!this.messagePublisher) throw new Error('MESSAGE_PUBLISHER_NOT_CONFIGURED');
    const now = this.clock().toISOString();
    const message = await this.messagePublisher.publish({
      id: input.clientMessageId ?? `${driverSub}#${input.idempotencyKey}`,
      orderId: `support-${driverSub}`,
      senderId: driverSub,
      senderRole: 'DRIVER',
      content: input.content,
      iv: input.iv,
      createdAt: now,
    }, { bearerToken });
    await this.repository.recordIdempotency(driverSub, input.idempotencyKey, 'SEND_SUPPORT_MESSAGE', message, now);
    return { ...message, replayed: false };
  }

  async listSupportMessages(driverSub, query) {
    const provider = await this.repository.getProvider(driverSub);
    if (!provider) throw notFound('PROVIDER_NOT_FOUND', 'Driver provider profile was not found');
    return this.repository.listMessages(`support-${driverSub}`, query);
  }

  async getDriverProfile(driverSub) {
    const [stored, provider] = await Promise.all([
      this.repository.getDriverProfile(driverSub),
      this.repository.getProvider(driverSub),
    ]);
    const providerSnapshot = provider ? {
      userId: provider.userId,
      status: provider.status,
      rejectionReason: provider.rejectionReason ?? null,
      earningsMultiplier: provider.earningsMultiplier ?? null,
      createdAt: provider.createdAt ?? null,
    } : null;
    if (!stored) return { profile: null, provider: providerSnapshot };
    const { stripeAgreementAcceptance, driverSub: storedSub, ...profile } = stored;
    return { profile, provider: providerSnapshot };
  }

  async upsertDriverProfile(driverSub, input) {
    const financialProfile = parseFinancialProfile(input.financialProfile, { curp: input.curp });
    if (input.stripeTermsVersion !== STRIPE_AGREEMENT_VERSION) throw badRequest('STRIPE_AGREEMENT_REQUIRED', 'Acepta las condiciones para activar los depósitos.');
    input = { ...input, financialProfile };
    if (!input.clientIp) throw badRequest('CLIENT_IP_REQUIRED', 'No se pudo registrar la aceptación. Intenta nuevamente.');
    input = { ...input, stripeAgreementAcceptance: { version: input.stripeTermsVersion, date: Math.floor(this.clock().getTime() / 1000), ip: input.clientIp } };
    const vehicleTier = normalizeServiceType(input.vehicleTier);
    if (!vehicleTier) throw badRequest('INVALID_VEHICLE_TIER', 'Driver profile has an unsupported vehicle tier');
    const expectedPathSegment = `/providers/${driverSub}/`;
    if (Object.values(input.documents).some(path => !path.includes(expectedPathSegment))) {
      throw forbidden('DOCUMENT_NOT_OWNED', 'Driver documents do not belong to the authenticated identity');
    }
    return this.executeIdempotent(
      driverSub,
      input.idempotencyKey,
      'UPSERT_DRIVER_PROFILE',
      async () => buildDriverProfilePlan({
        tables: this.tables,
        driverSub,
        input: { ...input, vehicleTier },
        idempotencyKey: input.idempotencyKey,
        now: this.clock().toISOString(),
      }),
    );
  }

  async submitPassengerFeedback(driverSub, orderId, input) {
    return this.executeIdempotent(driverSub, input.idempotencyKey, 'PASSENGER_FEEDBACK', async () => {
      const order = await this.repository.getOrder(orderId);
      if (!order?.carId) throw notFound('ORDER_NOT_FOUND', 'Completed trip was not found');
      const car = await this.repository.getCar(order.carId); assertCarOwned(car, driverSub);
      if (order.status !== 'COMPLETED') throw conflict('TRIP_NOT_COMPLETED', 'Passenger feedback requires a completed trip');
      return buildPassengerFeedbackPlan({ tables: this.tables, driverSub, car, order, input, now: this.clock().toISOString() });
    });
  }

  async passengerTripAssignment(passenger, orderId) {
    const order = await this.repository.getOrder(orderId);
    // Return the same response for a missing order and a trip belonging to a
    // different user. A passenger must never be able to enumerate trip IDs.
    if (!passengerOwnsOrder(passenger, order)) throw notFound('ORDER_NOT_FOUND', 'Trip was not found');
    if (!order.carId) throw conflict('DRIVER_NOT_ASSIGNED', 'A driver has not been assigned to this trip');
    const car = await this.repository.getCar(order.carId);
    if (!car?.userId) throw conflict('DRIVER_ASSIGNMENT_INVALID', 'Trip driver assignment is not available');
    return { order, car, driverSub: car.userId };
  }

  async passengerDriverRatingResponse(driverSub) {
    const summary = await this.repository.getDriverRatingSummary(driverSub);
    // The client already knows the assigned Order and driver. Return only the
    // average and the number of ratings used, without review details.
    return normalizedRatingSummary(summary);
  }

  /** Read-only, passenger-scoped aggregate for the driver assigned to a trip. */
  async getPassengerDriverRating(passenger, orderId) {
    const { driverSub } = await this.passengerTripAssignment(passenger, orderId);
    return this.passengerDriverRatingResponse(driverSub);
  }

  async getWallet(driverSub, { refreshStripe = false } = {}) {
    let provider = await this.repository.getProvider(driverSub);
    if (!provider) throw notFound('PROVIDER_NOT_FOUND', 'Driver provider profile was not found');
    let connectedBalance = null;
    if (refreshStripe && provider.stripeAccountId && this.stripeConnect) {
      const [account, stripeBalance] = await Promise.all([
        this.stripeConnect.getAccount(provider.stripeAccountId),
        this.stripeConnect.getBalance(provider.stripeAccountId, 'MXN'),
      ]);
      connectedBalance = stripeBalance;
      provider = await this.repository.syncStripeAccount(provider.id, driverSub, {
        ...account,
        refreshedAt: this.clock().toISOString(),
      });
      if (!provider) throw conflict('STRIPE_ACCOUNT_SYNC_CONFLICT', 'Connected account status could not be saved');
    }
    const wallet = await this.repository.getWallet(driverSub, provider);
    if (!connectedBalance) return wallet;
    return {
      ...wallet,
      availableCents: wallet.availableCents + connectedBalance.availableCents,
      pendingCents: wallet.pendingCents + connectedBalance.pendingCents,
    };
  }

  async getTripHistory(driverSub, query) {
    const provider = await this.repository.getProvider(driverSub);
    if (!provider) throw notFound('PROVIDER_NOT_FOUND', 'Driver provider profile was not found');
    return this.repository.getTripHistory(driverSub, query);
  }

  async createOnboardingLink(driverSub, input) {
    const replay = await this.replay(driverSub, input.idempotencyKey, 'CREATE_ONBOARDING_LINK');
    if (replay) return replay;
    if (!this.stripeConnect) throw unavailable('STRIPE_NOT_CONFIGURED', 'Stripe Connect onboarding is not configured');
    let provider = await this.repository.getProvider(driverSub);
    if (!provider) throw notFound('PROVIDER_NOT_FOUND', 'Driver provider profile was not found');
    const profile = await this.repository.getDriverProfile(driverSub);
    const displayName = [profile?.firstName, profile?.lastName].filter(Boolean).join(' ');
    let accountId = provider.stripeAccountId;
    if (!accountId) {
      const created = await this.stripeConnect.createAccount({
        driverSub,
        email: provider.email ?? null,
        displayName,
        profile,
        // One Connect account per stable Cognito subject. A retried request
        // must resolve to the same Stripe account, not create an orphan.
        idempotencyKey: `connect-custom-v1:${driverSub}`,
        reserveCreation: fingerprint => this.repository.reserveStripeCreation(provider.id, driverSub, fingerprint, this.clock().toISOString()),
      });
      const attached = await this.repository.attachStripeAccount(
        provider.id,
        driverSub,
        created.accountId,
        this.clock().toISOString(),
      );
      if (attached?.stripeAccountId) {
        provider = attached;
        accountId = attached.stripeAccountId;
      } else {
        provider = await this.repository.getProvider(driverSub);
        accountId = provider?.stripeAccountId;
      }
      if (!accountId) throw conflict('STRIPE_ACCOUNT_ATTACH_CONFLICT', 'Connected account could not be attached to the driver profile');
    }
    await this.stripeConnect.ensureAutomaticPayouts(accountId);
    const result = await this.stripeConnect.createOnboardingLink({
      accountId, returnUrl: input.returnUrl, refreshUrl: input.refreshUrl,
      idempotencyKey: `${driverSub}:${input.idempotencyKey}`,
    });
    const now = this.clock().toISOString();
    await this.repository.recordIdempotency(driverSub, input.idempotencyKey, 'CREATE_ONBOARDING_LINK', result, now);
    return { ...result, replayed: false };
  }

  async createConnectSession(driverSub, input) {
    if (!this.stripeConnect) throw unavailable('STRIPE_NOT_CONFIGURED', 'Stripe Connect embedded onboarding is not configured');
    let provider = await this.repository.getProvider(driverSub);
    if (!provider) throw notFound('PROVIDER_NOT_FOUND', 'Driver provider profile was not found');
    if (provider.userId !== driverSub) throw forbidden('PROVIDER_NOT_OWNED', 'Driver provider profile does not belong to the authenticated driver');
    const profile = await this.repository.getDriverProfile(driverSub);
    const displayName = [profile?.firstName, profile?.lastName].filter(Boolean).join(' ');
    let accountId = provider.stripeAccountId;
    if (!accountId) {
      const created = await this.stripeConnect.createAccount({
        driverSub,
        email: provider.email ?? null,
        displayName,
        profile,
        idempotencyKey: `connect-custom-v1:${driverSub}`,
        reserveCreation: fingerprint => this.repository.reserveStripeCreation(provider.id, driverSub, fingerprint, this.clock().toISOString()),
      });
      const attached = await this.repository.attachStripeAccount(
        provider.id,
        driverSub,
        created.accountId,
        this.clock().toISOString(),
      );
      if (attached?.stripeAccountId) {
        provider = attached;
        accountId = attached.stripeAccountId;
      } else {
        provider = await this.repository.getProvider(driverSub);
        accountId = provider?.stripeAccountId;
      }
      if (!accountId) throw conflict('STRIPE_ACCOUNT_ATTACH_CONFLICT', 'Connected account could not be attached to the driver profile');
    }
    await this.stripeConnect.verifyAccountBinding({ accountId, driverSub });
    const session = await this.stripeConnect.createAccountSession({ accountId });
    // AccountSession.clientSecret is single-use and must never be persisted,
    // logged, or included in an idempotency replay record. The caller obtains
    // a fresh session whenever the embedded component asks for one.
    return { ...session, replayed: false };
  }

  async attachBankAccount(driverSub, input) {
    if (!this.stripeConnect) throw unavailable('STRIPE_NOT_CONFIGURED', 'Stripe Connect is not configured');
    let provider = await this.repository.getProvider(driverSub);
    if (!provider) throw notFound('PROVIDER_NOT_FOUND', 'Driver provider profile was not found');
    const profile = await this.repository.getDriverProfile(driverSub);
    if (!profile?.financialProfile || !profile.stripeAgreementAcceptance) throw conflict('DRIVER_VERIFICATION_REQUIRED', 'Faltan los nuevos datos del registro en tu expediente. GO DELUXE debe completar tu registro antes de habilitar depósitos.');
    if (provider.status !== 'APPROVED') throw conflict('DRIVER_NOT_APPROVED', 'Tu expediente aún está en revisión.');
    let accountId = provider.stripeAccountId;
    if (!accountId) {
      const created = await this.stripeConnect.createAccount({ driverSub, email: provider.email, profile, idempotencyKey: `connect-custom-v1:${driverSub}`, reserveCreation: fingerprint => this.repository.reserveStripeCreation(provider.id, driverSub, fingerprint, this.clock().toISOString()) });
      const attached = await this.repository.attachStripeAccount(provider.id, driverSub, created.accountId, this.clock().toISOString());
      accountId = attached?.stripeAccountId ?? (await this.repository.getProvider(driverSub))?.stripeAccountId;
      if (!accountId) throw conflict('STRIPE_ACCOUNT_ATTACH_CONFLICT', 'No se pudo asociar la cuenta al conductor.');
    }
    await this.stripeConnect.updateDriverVerification({ accountId, driverSub, email: provider.email, profile, acceptance: profile.stripeAgreementAcceptance, idempotencyKey: `verify:${driverSub}:${input.idempotencyKey}` });
    const result = await this.stripeConnect.attachBankAccount({
      accountId,
      clabe: input.clabe,
      driverSub,
      clientIp: input.clientIp,
      idempotencyKey: `bank-account:${driverSub}:${input.idempotencyKey}`,
    });
    let account = await this.stripeConnect.getAccount(accountId);
    let synced = await this.repository.syncStripeAccount(provider.id, driverSub, {
      ...account, refreshedAt: this.clock().toISOString(),
    });
    if (!synced) throw conflict('STRIPE_ACCOUNT_SYNC_CONFLICT', 'La cuenta bancaria se envió; actualiza la billetera para confirmar su estado.');
    // Legacy approved profiles had only four documents. Keep their bank link
    // intact; Stripe remains restricted until the missing reverse is supplied.
    if (profile.documents?.ineBackPhotoUri) await this.sendSavedIdentityDocument(driverSub, provider, profile);
    return { ...result, clabeLast4: result.last4 };
  }

  async sendSavedIdentityDocument(driverSub, provider, profile) {
    const accountId = provider.stripeAccountId;
    if (!accountId) return { status: 'NOT_REQUIRED', submitted: false };
    if (profile?.userId !== driverSub || !profile.stripeAgreementAcceptance) {
      throw forbidden('DRIVER_IDENTITY_MISMATCH', 'El expediente no corresponde al conductor autorizado.');
    }
    const identity = await this.stripeConnect.getIdentityStatus({ accountId, driverSub });
    if (!profile.documents?.inePhotoUri || !profile.documents.ineBackPhotoUri) {
      return { ...identity, submitted: false, missingSavedDocument: true };
    }
    if (identity.status !== 'REQUIRED' || identity.documentAttached || identity.documentRejected) {
      return { ...identity, submitted: false };
    }
    if (!this.documents?.readIdentityDocument) throw unavailable('IDENTITY_DOCUMENT_STORAGE_UNAVAILABLE', 'No se pudo consultar la INE guardada.');
    const [front, back] = await Promise.all([
      this.documents.readIdentityDocument(profile, 'front'),
      this.documents.readIdentityDocument(profile, 'back'),
    ]);
    const version = createHash('sha256').update(JSON.stringify([
      accountId, profile.documents.inePhotoUri, profile.documents.ineBackPhotoUri,
    ])).digest('hex').slice(0, 32);
    const submitted = await this.stripeConnect.submitIdentityDocument({
      accountId, driverSub, front, back, idempotencyKey: `identity:${driverSub}:${version}`,
    });
    if (submitted.submitted) {
      const account = await this.stripeConnect.getAccount(accountId);
      const synced = await this.repository.syncStripeAccount(provider.id, driverSub, {
        ...account, refreshedAt: this.clock().toISOString(),
      });
      if (!synced) throw conflict('STRIPE_ACCOUNT_SYNC_CONFLICT', 'La verificación se envió; actualiza la billetera para confirmar su estado.');
    }
    return submitted;
  }

  async getDriverIdentityStatus(driverSub) {
    if (!this.stripeConnect) throw unavailable('STRIPE_NOT_CONFIGURED', 'La verificación no está disponible.');
    const provider = await this.repository.getProvider(driverSub);
    if (!provider?.stripeAccountId) return { status: 'NOT_REQUIRED', payoutsEnabled: false, correctionRequired: false };
    return this.stripeConnect.getIdentityStatus({ accountId: provider.stripeAccountId, driverSub });
  }

  async submitDriverIdentityDocument(driverSub, input) {
    if (!this.stripeConnect) throw unavailable('STRIPE_NOT_CONFIGURED', 'La verificación no está disponible.');
    const provider = await this.repository.getProvider(driverSub);
    if (!provider?.stripeAccountId || !provider.stripeExternalAccountLast4) throw conflict('BANK_ACCOUNT_REQUIRED', 'Vincula tu CLABE antes de enviar la INE.');
    if (provider.status !== 'APPROVED') throw forbidden('DRIVER_NOT_APPROVED', 'Tu registro aún está en revisión.');
    if (input.saved === true) {
      const profile = await this.repository.getDriverProfile(driverSub);
      return this.sendSavedIdentityDocument(driverSub, provider, profile);
    }
    // Images are passed in memory to Stripe. Never persist them in idempotency,
    // audit records, Provider, the registration documents, or S3.
    return this.stripeConnect.submitIdentityDocument({ accountId: provider.stripeAccountId, driverSub, front: input.front, back: input.back, idempotencyKey: `identity:${driverSub}:${input.idempotencyKey}` });
  }

  async createBackupMethodLink(driverSub, input) {
    const replay = await this.replay(driverSub, input.idempotencyKey, 'CREATE_BACKUP_METHOD_LINK');
    if (replay) return replay;
    if (!this.stripeConnect) throw unavailable('STRIPE_NOT_CONFIGURED', 'Stripe backup card setup is not configured');
    let provider = await this.repository.getProvider(driverSub);
    if (!provider) throw notFound('PROVIDER_NOT_FOUND', 'Driver provider profile was not found');
    let customerId = provider.stripeBackupCustomerId;
    if (!customerId) {
      const created = await this.stripeConnect.createBackupCustomer({
        driverSub,
        email: provider.email ?? null,
        idempotencyKey: `driver-backup-customer:${driverSub}`,
      });
      customerId = created.customerId;
    }
    const now = this.clock().toISOString();
    const attached = await this.repository.attachStripeBackupCustomer(
      provider.id,
      driverSub,
      customerId,
      { acceptedAt: now, termsVersion: BACKUP_TERMS_VERSION },
      now,
    );
    provider = attached ?? await this.repository.getProvider(driverSub);
    if (provider?.stripeBackupCustomerId !== customerId) {
      throw conflict('STRIPE_BACKUP_CUSTOMER_CONFLICT', 'Backup card customer could not be attached to the driver');
    }
    const result = await this.stripeConnect.createBackupSetupSession({
      driverSub,
      customerId,
      successUrl: input.successUrl,
      cancelUrl: input.cancelUrl,
      idempotencyKey: `${driverSub}:${input.idempotencyKey}`,
    });
    await this.repository.recordIdempotency(driverSub, input.idempotencyKey, 'CREATE_BACKUP_METHOD_LINK', result, now);
    return { ...result, replayed: false };
  }

  async createBackupMethodSetupIntent(driverSub, input) {
    if (input.consentAccepted !== true) {
      throw badRequest('BACKUP_CONSENT_REQUIRED', 'Explicit consent is required before saving a backup card');
    }
    if (!this.stripeConnect) throw unavailable('STRIPE_NOT_CONFIGURED', 'Stripe backup card setup is not configured');
    let provider = await this.repository.getProvider(driverSub);
    if (!provider) throw notFound('PROVIDER_NOT_FOUND', 'Driver provider profile was not found');
    let customerId = provider.stripeBackupCustomerId;
    if (!customerId) {
      const created = await this.stripeConnect.createBackupCustomer({
        driverSub,
        email: provider.email ?? null,
        idempotencyKey: `driver-backup-customer:${driverSub}`,
      });
      customerId = created.customerId;
    }
    const now = this.clock().toISOString();
    const attached = await this.repository.attachStripeBackupCustomer(
      provider.id,
      driverSub,
      customerId,
      { acceptedAt: now, termsVersion: BACKUP_TERMS_VERSION },
      now,
    );
    provider = attached ?? await this.repository.getProvider(driverSub);
    if (provider?.stripeBackupCustomerId !== customerId) {
      throw conflict('STRIPE_BACKUP_CUSTOMER_CONFLICT', 'Backup card customer could not be attached to the driver');
    }

    // SetupIntent client secrets are single-purpose credentials.  Deliberately
    // do not call recordIdempotency here; a retry uses Stripe's idempotency key
    // and no secret is persisted in our database.
    const result = await this.stripeConnect.createBackupSetupIntent({
      driverSub,
      customerId,
      idempotencyKey: `${driverSub}:${input.idempotencyKey}`,
    });
    return { ...result, replayed: false };
  }

  async confirmBackupMethod(driverSub, input) {
    const replay = await this.replay(driverSub, input.idempotencyKey, 'CONFIRM_BACKUP_METHOD');
    if (replay) return replay;
    if (!this.stripeConnect) throw unavailable('STRIPE_NOT_CONFIGURED', 'Stripe backup card setup is not configured');
    const provider = await this.repository.getProvider(driverSub);
    if (!provider?.stripeBackupCustomerId) {
      throw conflict('STRIPE_BACKUP_SETUP_REQUIRED', 'Start backup card setup before confirming it');
    }
    const evidence = await this.stripeConnect.confirmBackupSetupSession({
      driverSub,
      customerId: provider.stripeBackupCustomerId,
      sessionId: input.sessionId,
    });
    return this.repository.confirmStripeBackupMethod({ provider, evidence, idempotencyKey: input.idempotencyKey, now: this.clock().toISOString() });
  }

  async confirmBackupMethodSetupIntent(driverSub, input) {
    const replay = await this.replay(driverSub, input.idempotencyKey, 'CONFIRM_BACKUP_METHOD');
    if (replay) return replay;
    if (!this.stripeConnect) throw unavailable('STRIPE_NOT_CONFIGURED', 'Stripe backup card setup is not configured');
    const provider = await this.repository.getProvider(driverSub);
    if (!provider?.stripeBackupCustomerId) {
      throw conflict('STRIPE_BACKUP_SETUP_REQUIRED', 'Start backup card setup before confirming it');
    }
    const evidence = await this.stripeConnect.confirmBackupSetupIntent({
      driverSub,
      customerId: provider.stripeBackupCustomerId,
      setupIntentId: input.setupIntentId,
    });
    return this.repository.confirmStripeBackupMethod({
      provider,
      evidence,
      idempotencyKey: input.idempotencyKey,
      now: this.clock().toISOString(),
    });
  }

  async getPayouts(driverSub, query) {
    const provider = await this.repository.getProvider(driverSub);
    if (!provider) throw notFound('PROVIDER_NOT_FOUND', 'Driver provider profile was not found');
    if (!provider.stripeAccountId) return { items: [], nextToken: null };
    if (!this.stripeConnect) throw unavailable('STRIPE_NOT_CONFIGURED', 'Stripe payout history is not configured');
    return this.stripeConnect.listPayouts({
      accountId: provider.stripeAccountId,
      limit: query.limit,
      nextToken: query.nextToken,
    });
  }

  async claimDriverSession(driverSub, input) {
    const provider = await this.repository.getProvider(driverSub);
    // Registration legitimately reaches the app before a Provider row exists;
    // preserve that explicit, non-error state for the mobile bootstrap.
    if (!provider) return { ok: true, skipped: true, code: 'PROVIDER_NOT_FOUND' };
    const now = this.clock().toISOString();
    const session = await this.repository.claimDriverSession(driverSub, {
      sessionId: input.sessionId,
      sessionTokenHash: hashSessionToken(input.sessionToken),
      startedAt: now,
      lastSeenAt: now,
      ...(input.fcmToken ? { fcmToken: input.fcmToken } : {}),
    });
    return { ok: true, code: 'SESSION_CLAIMED', session: sessionResponse(session) };
  }

  async touchDriverSession(driverSub, input, { updateFcmToken = false, allowClaim = true } = {}) {
    const provider = await this.repository.getProvider(driverSub);
    if (!provider) throw notFound('PROVIDER_NOT_FOUND', 'Driver provider profile was not found');
    const expected = { sessionId: input.sessionId, sessionTokenHash: hashSessionToken(input.sessionToken) };
    const current = await this.repository.getDriverSession(driverSub);
    if (!current && allowClaim) return this.claimDriverSession(driverSub, input);
    if (!current) throw conflict('SESSION_NOT_ACTIVE', 'Driver session is not active');
    if (current.sessionId !== expected.sessionId || current.sessionTokenHash !== expected.sessionTokenHash) {
      throw forbidden('SESSION_REPLACED', 'The driver session was replaced by another device');
    }
    const updated = await this.repository.touchDriverSession(driverSub, expected, {
      lastSeenAt: this.clock().toISOString(),
      ...(updateFcmToken && input.fcmToken ? { fcmToken: input.fcmToken } : {}),
      ...(updateFcmToken && input.fcmToken === null ? { clearFcmToken: true } : {}),
    });
    if (!updated) throw forbidden('SESSION_REPLACED', 'The driver session was replaced by another device');
    return {
      ok: true,
      code: updateFcmToken ? 'FCM_TOKEN_UPDATED' : 'SESSION_ACTIVE',
      session: sessionResponse(updated),
    };
  }

  async executeWithDriverSession(driverSub, envelope, execute) {
    const expected = {
      sessionId: envelope.sessionId,
      sessionTokenHash: hashSessionToken(envelope.sessionToken),
    };
    let current = await this.repository.getDriverSession(driverSub);
    if (!current) {
      const now = this.clock().toISOString();
      current = await this.repository.claimDriverSession(driverSub, {
        ...expected,
        startedAt: now,
        lastSeenAt: now,
      });
    }
    if (!current || current.sessionId !== expected.sessionId || current.sessionTokenHash !== expected.sessionTokenHash) {
      throw forbidden('SESSION_REPLACED', 'The driver session is not active on this device');
    }
    return execute(envelope.command);
  }

  async releaseDriverSession(driverSub, input) {
    const provider = await this.repository.getProvider(driverSub);
    if (!provider) return { ok: true, skipped: true, code: 'PROVIDER_NOT_FOUND' };
    const expected = {
      sessionId: input.sessionId,
      sessionTokenHash: hashSessionToken(input.sessionToken),
    };
    const current = await this.repository.getDriverSession(driverSub);
    if (!current || current.sessionId !== expected.sessionId || current.sessionTokenHash !== expected.sessionTokenHash) {
      return { ok: true, skipped: true, code: 'SESSION_NOT_ACTIVE' };
    }

    // Release is deliberately ordered after canonical deactivation. A stale
    // device cannot deactivate a replacement session, and a transient failure
    // leaves credentials available so the client can retry safely.
    if (input.carId) {
      const [car, lock] = await Promise.all([
        this.repository.getCar(input.carId),
        this.repository.getDriverLock(driverSub),
      ]);
      assertCarOwned(car, driverSub);
      if (lock || car.orderID) {
        throw conflict('ACTIVE_TRIP_EXISTS', 'Driver session cannot close during an active trip');
      }
      if (car.isActive) {
        await this.updateAvailability(driverSub, {
          carId: car.id,
          isAvailable: false,
          idempotencyKey: `session-release:${input.sessionId}`,
        });
      }
    }

    const released = await this.repository.releaseDriverSession(driverSub, expected);
    return released
      ? { ok: true, code: 'SESSION_RELEASED' }
      : { ok: true, skipped: true, code: 'SESSION_NOT_ACTIVE' };
  }
}
