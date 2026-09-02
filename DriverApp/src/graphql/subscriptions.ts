export const onCreateOrder = /* GraphQL */ `
  subscription OnCreateOrder {
    onCreateOrder {
      id
      type
      status
      fareTotal
      baseFare
      multiplierApplied
      distance
      originAddress
      destAddress
      originLatitude
      originLongitude
      destLatitude
      destLongitude
      passengerUsername
      preferences
      userId
      carId
      paymentIntentId
      paymentStatus
      currency
      providerEarningsAmountCents
      platformFeeAmountCents
      createdAt
      updatedAt
    }
  }
`;

export const onUpdateOrderById = /* GraphQL */ `
  subscription OnUpdateOrder($filter: ModelSubscriptionOrderFilterInput) {
    onUpdateOrder(filter: $filter) {
      id
      type
      status
      fareTotal
      baseFare
      multiplierApplied
      distance
      originAddress
      destAddress
      originLatitude
      originLongitude
      destLatitude
      destLongitude
      passengerUsername
      preferences
      userId
      carId
      paymentIntentId
      paymentStatus
      currency
      providerEarningsAmountCents
      platformFeeAmountCents
      createdAt
      updatedAt
    }
  }
`;

export const onUpdateCarById = /* GraphQL */ `
  subscription OnUpdateCar($filter: ModelSubscriptionCarFilterInput) {
    onUpdateCar(filter: $filter) {
      id
      type
      latitude
      longitude
      heading
      isActive
      userId
      orderID
    }
  }
`;

export const onUpdateProviderByUserId = /* GraphQL */ `
  subscription OnUpdateProvider($filter: ModelSubscriptionProviderFilterInput) {
    onUpdateProvider(filter: $filter) {
      id
      email
      username
      status
      statusIndex
      userId
      phone
      city
      curp
      vehicleModel
      vehiclePlate
      vehicleTier
      profilePhotoUri
      licensePhotoUri
      circulationCardPhotoUri
      reviewedAt
      rejectionReason
      activeSessionId
      activeSessionStartedAt
      activeSessionLastSeenAt
      activeSessionExpiresAt
      createdAt
      updatedAt
    }
  }
`;

export const onCreateMessage = `subscription OnCreateMessage($filter: ModelSubscriptionMessageFilterInput) { onCreateMessage(filter: $filter) { id orderId senderId senderRole content iv createdAt } }`;

export const onPayoutUpdated = /* GraphQL */ `
  subscription OnPayoutUpdated($providerUserId: ID!) {
    onUpdatePayout(filter: { providerUserId: { eq: $providerUserId } }) {
      id
      providerUserId
      orderId
      transferId
      payoutId
      destinationAccountId
      amountCents
      currency
      status
      failureCode
      failureReason
      scheduledAt
      paidAt
    }
  }
`;

export const onProviderStripeUpdated = /* GraphQL */ `
  subscription OnProviderStripeUpdated($userId: ID!) {
    onUpdateProvider(filter: { userId: { eq: $userId } }) {
      id
      stripeAccountId
      stripeAccountStatus
      stripeChargesEnabled
      stripePayoutsEnabled
      stripeDetailsSubmitted
      stripeExternalAccountLast4
      stripeOnboardingCompletedAt
      isBlocked
      blockedReason
      blockedAt
    }
  }
`;
