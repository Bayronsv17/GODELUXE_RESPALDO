export const createCar = /* GraphQL */ `
  mutation CreateCar($input: CreateCarInput!) {
    createCar(input: $input) {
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

export const updateCar = /* GraphQL */ `
  mutation UpdateCar($input: UpdateCarInput!) {
    updateCar(input: $input) {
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

export const updateOrder = /* GraphQL */ `
  mutation UpdateOrder($input: UpdateOrderInput!) {
    updateOrder(input: $input) {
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

export const createOrder = /* GraphQL */ `
  mutation CreateOrder($input: CreateOrderInput!) {
    createOrder(input: $input) {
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

export const createUser = /* GraphQL */ `
  mutation CreateUser($input: CreateUserInput!) {
    createUser(input: $input) {
      id
      username
      email
    }
  }
`;

export const createProvider = /* GraphQL */ `
  mutation CreateProvider($input: CreateProviderInput!) {
    createProvider(input: $input) {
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

export const updateProvider = /* GraphQL */ `
  mutation UpdateProvider($input: UpdateProviderInput!) {
    updateProvider(input: $input) {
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

export const createAdminNotification = /* GraphQL */ `
  mutation CreateAdminNotification($input: CreateAdminNotificationInput!) {
    createAdminNotification(input: $input) {
      id
      type
      title
      message
      status
      providerId
      userId
      driverUserId
      orderId
      driverName
      lat
      lng
      createdAt
      updatedAt
    }
  }
`;
export const createMessage = `mutation CreateMessage($input: CreateMessageInput!) { createMessage(input: $input) { id orderId senderId senderRole content iv createdAt } }`;

export const createDriverOrderDecline = /* GraphQL */ `
  mutation CreateDriverOrderDecline($input: CreateDriverOrderDeclineInput!) {
    createDriverOrderDecline(input: $input) {
      id
      orderId
      driverUserId
      declinedAt
      ttl
      createdAt
    }
  }
`;

export const sendSecureChatMessage = /* GraphQL */ `
  mutation SendSecureChatMessage(
    $orderId: ID!
    $senderRole: String!
    $content: String!
    $iv: String!
  ) {
    sendSecureChatMessage(
      orderId: $orderId
      senderRole: $senderRole
      content: $content
      iv: $iv
    ) {
      id
      orderId
      senderId
      senderRole
      content
      iv
      createdAt
    }
  }
`;
