export const listCarsByUser = /* GraphQL */ `
  query ListCarsByUser($userId: ID!) {
    listCars(filter: { userId: { eq: $userId } }) {
      items {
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
  }
`;

export const listNewOrders = /* GraphQL */ `
  query ListNewOrders {
    listOrders(filter: { status: { eq: "PENDING" } }) {
      items {
        id
        type
        status
        createdAt
        originLatitude
        originLongitude
        destLatitude
        destLongitude
        passengerUsername
        carId
        paymentIntentId
        paymentStatus
      }
    }
  }
`;

export const listUnfulfilledOrders = /* GraphQL */ `
  query ListUnfulfilledOrders {
    listOrders(
      filter: {
        and: [
          { status: { ne: "COMPLETED" } }
          { status: { ne: "CANCELLED" } }
        ]
      }
    ) {
      items {
        id
        type
        status
        createdAt
        originLatitude
        originLongitude
        destLatitude
        destLongitude
        passengerUsername
        carId
        paymentIntentId
        paymentStatus
      }
    }
  }
`;

export const getOrderById = /* GraphQL */ `
  query GetOrder($id: ID!) {
    getOrder(id: $id) {
      id
      status
      type
      originLatitude
      originLongitude
      destLatitude
      destLongitude
      passengerUsername
      carId
      createdAt
      paymentIntentId
      paymentStatus
    }
  }
`;

export const getCarById = /* GraphQL */ `
  query GetCar($id: ID!) {
    getCar(id: $id) {
      id
      type
      latitude
      longitude
      heading
      isActive
      orderID
    }
  }
`;

export const getProviderById = /* GraphQL */ `
  query GetProvider($id: ID!) {
    getProvider(id: $id) {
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
      isBlocked
      blockedReason
      blockedAt
      fcmToken
      activeSessionId
      activeSessionStartedAt
      activeSessionLastSeenAt
      activeSessionExpiresAt
      createdAt
      updatedAt
    }
  }
`;

export const providersByUserId = /* GraphQL */ `
  query ProvidersByUserId($userId: ID!) {
    providersByUserId(userId: $userId) {
      items {
        id
        email
        username
        status
        statusIndex
        userId
        phone
        city
        curp
        vehicleBrand
        vehicleModel
        vehicleYear
        vehiclePlate
        vehicleTier
        profilePhotoUri
        licensePhotoUri
        inePhotoUri
        circulationCardPhotoUri
        licenseNumber
        autoColor
        reviewedAt
        rejectionReason
        isBlocked
        blockedReason
        blockedAt
        fcmToken
        activeSessionId
        activeSessionStartedAt
        activeSessionLastSeenAt
        activeSessionExpiresAt
        createdAt
        updatedAt
      }
    }
  }
`;

export const ordersByCarId = /* GraphQL */ `
  query OrdersByCarId($carId: ID!, $limit: Int, $nextToken: String) {
    ordersByCarId(carId: $carId, limit: $limit, nextToken: $nextToken) {
      items {
        id
        status
        type
        createdAt
        originLatitude
        originLongitude
        destLatitude
        destLongitude
        passengerUsername
        carId
        paymentIntentId
        paymentStatus
      }
    }
  }
`;

export const messagesByOrderId = /* GraphQL */ `
  query MessagesByOrderId($orderId: ID!, $limit: Int, $nextToken: String) {
    messagesByOrderId(
      orderId: $orderId
      sortDirection: ASC
      limit: $limit
      nextToken: $nextToken
    ) {
      items {
        id
        orderId
        senderId
        senderRole
        content
        iv
        createdAt
      }
      nextToken
    }
  }
`;

export const getProviderStripeStatus = /* GraphQL */ `
  query GetProviderStripeStatus($userId: ID!) {
    providersByUserId(userId: $userId, limit: 1) {
      items {
        id
        email
        stripeAccountId
        stripeAccountStatus
        stripeChargesEnabled
        stripePayoutsEnabled
        stripeDetailsSubmitted
        stripeExternalAccountLast4
        stripeOnboardingCompletedAt
      }
    }
  }
`;
