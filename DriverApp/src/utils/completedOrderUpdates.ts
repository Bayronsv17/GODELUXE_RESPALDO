import { Order } from '../types';

/**
 * Applies passenger feedback without allowing a partial AppSync subscription
 * payload to overwrite the completed trip's locked financial snapshot.
 */
export const mergeCompletedOrderFeedback = (previous: Order, updated: Order): Order => ({
  ...previous,
  ...(updated.providerRating != null ? { providerRating: updated.providerRating } : {}),
  providerComment: updated.providerComment === undefined
    ? previous.providerComment
    : updated.providerComment,
  providerReviewedAt: updated.providerReviewedAt === undefined
    ? previous.providerReviewedAt
    : updated.providerReviewedAt,
});
