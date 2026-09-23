import { randomUUID } from 'node:crypto';
import { AppError, conflict, notFound } from '../errors.js';
import { DOCUMENT_FIELDS } from './contracts.js';
import { ownedDocumentKey } from './documents.js';
import { assertIdentity, digest, documentList, pick, profileKeys, providerKeys, reviewVersion } from './model.js';
import { decisionScope } from './repository.js';
import { buildReviewPlan } from './review-plan.js';

export class AdminDriverService {
  constructor({ repository, driverRepository, documents, tables, clock = () => new Date() }) {
    Object.assign(this, { repository, driverRepository, documentStore: documents, tables, clock });
  }
  async dossier(id) {
    const provider = await this.repository.getProvider(id);
    if (!provider) throw notFound('DRIVER_NOT_FOUND', 'Provider was not found');
    assertIdentity(provider);
    const profile = await this.repository.getProfile(provider.userId);
    assertIdentity(provider, profile);
    return { provider, profile, version: reviewVersion(provider, profile) };
  }
  async listDrivers(query) {
    const page = await this.repository.listProviders(query);
    return { ...page, items: page.items.map(item => ({ ...item, driverId: item.id })) };
  }
  async detail(id) {
    const { provider, profile, version } = await this.dossier(id);
    const [user, cars] = await Promise.all([
      this.repository.getUser(provider.userId), this.driverRepository.listCarsByDriver(provider.userId),
    ]);
    return { driverId: id, userId: provider.userId, version, provider: pick(provider, providerKeys),
      profile: profile ? pick(profile, profileKeys) : null,
      user: user ? pick(user, ['id', 'username', 'email', 'createdAt']) : null,
      cars: cars.map(car => pick(car, ['id', 'userId', 'type', 'isActive', 'orderID'])), documents: documentList(profile) };
  }
  async documents(id) {
    const { profile, version } = await this.dossier(id);
    return { driverId: id, version, items: documentList(profile) };
  }
  async documentUrl(actorSub, id, type) {
    const { provider, profile, version } = await this.dossier(id);
    const key = ownedDocumentKey(profile, type);
    const { snapshot, url } = await this.documentStore.preview(key, type);
    const now = this.clock();
    const token = randomUUID();
    await this.repository.recordDocumentAccess({
      scopeKey: `ADMIN_DOCUMENT#${token}`, actorSub, providerId: id, driverSub: provider.userId, type,
      version, key, snapshot, expiresAt: now.getTime() + 30 * 60 * 1000,
    }, {
      id: `${now.toISOString()}#DOCUMENT_URL#${token}`, driverSub: provider.userId, providerId: id,
      actorSub, actorRole: 'ADMIN', operation: 'DOCUMENT_URL_ISSUED', occurredAt: now.toISOString(),
      details: { type, version, keyHash: digest(key), ...snapshot },
    });
    return { driverId: id, documentType: type, version, url, expiresAt: new Date(now.getTime() + 300_000).toISOString(),
      reviewToken: token, reviewTokenExpiresAt: new Date(now.getTime() + 1_800_000).toISOString(), ...snapshot };
  }
  async audit(id, query) {
    const { provider } = await this.dossier(id);
    return this.repository.listAudit(provider.userId, query);
  }
  async approvedDocuments(actorSub, provider, profile, version, tokens) {
    const snapshots = {};
    for (const type of Object.keys(DOCUMENT_FIELDS).filter(type => type !== 'ineBack' || Boolean(profile?.documents?.ineBackPhotoUri))) {
      const key = ownedDocumentKey(profile, type);
      const receipt = await this.repository.getReceipt(tokens[type]);
      if (!receipt || receipt.actorSub !== actorSub || receipt.providerId !== provider.id || receipt.type !== type
        || receipt.driverSub !== provider.userId || receipt.version !== version || receipt.key !== key || receipt.expiresAt <= this.clock().getTime()) {
        throw conflict('DOCUMENT_REVIEW_REQUIRED', 'Open each current document with this administrator before approving');
      }
      const current = await this.documentStore.metadata(key);
      if (digest(current) !== digest(receipt.snapshot)) throw conflict('DOCUMENT_CHANGED', 'The document changed after the preview; review it again');
      snapshots[type] = { keyHash: digest(key), ...current };
    }
    return snapshots;
  }
  async decide(actorSub, id, action, input) {
    const scopeKey = decisionScope(actorSub, id, input.idempotencyKey);
    const requestHash = digest({ action, input });
    const replay = async () => {
      const previous = await this.repository.getDecision(scopeKey);
      if (!previous) return null;
      if (previous.requestHash !== requestHash) throw conflict('IDEMPOTENCY_KEY_REUSED', 'Use a new key for a different decision');
      return { ...previous.result, replayed: true };
    };
    const previous = await replay();
    if (previous) return previous;
    const { provider, profile, version } = await this.dossier(id);
    if (version !== input.expectedVersion || provider.status !== 'PENDING_APPROVAL') {
      const raced = await replay();
      if (raced) return raced;
      throw conflict('DRIVER_STATE_CHANGED', 'Only the current pending application can be reviewed');
    }
    let documents = null;
    if (action === 'approve') {
      if (provider.isBlocked) throw conflict('DRIVER_BLOCKED', 'A blocked driver cannot be approved');
      if (!profile || ['firstName', 'lastName', 'phone', 'city', 'curp', 'vehicleModel', 'vehiclePlate', 'vehicleTier'].some(field => !profile[field])) {
        throw new AppError(422, 'PROFILE_INCOMPLETE', 'Required registration fields are missing');
      }
      documents = await this.approvedDocuments(actorSub, provider, profile, version, input.documentReviewTokens);
    }
    const plan = buildReviewPlan({ tables: this.tables, provider, profile, actorSub, action, input,
      now: this.clock().toISOString(), requestHash, scopeKey, documents });
    try { await this.repository.transact(plan.transactItems); }
    catch (error) {
      if (error.code !== 'DRIVER_STATE_CHANGED') throw error;
      const raced = await replay();
      if (raced) return raced;
      throw error;
    }
    return { ...plan.result, replayed: false };
  }
}
