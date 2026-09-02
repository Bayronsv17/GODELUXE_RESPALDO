import { authClient, client } from '../amplifyConfig';
import { updateDriverCar, updateOrderData } from '../amplifyDataService';

const mockEnqueue = jest.fn();

jest.mock('../amplifyConfig', () => ({
  authClient: { graphql: jest.fn() },
  client: { graphql: jest.fn() },
}));

jest.mock('../../store/useOfflineQueueStore', () => ({
  useOfflineQueueStore: {
    getState: () => ({
      isConnected: true,
      enqueue: mockEnqueue,
    }),
  },
}));

describe('amplifyDataService updateOrder authentication fallback', () => {
  const authGraphql = authClient.graphql as jest.Mock;
  const apiKeyGraphql = client.graphql as jest.Mock;
  const input = { id: 'order-123', passengerRating: 5 };
  const condition = {
    and: [
      { status: { eq: 'PENDING' } },
      { carId: { attributeExists: false } },
    ],
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('blocks lifecycle fields before any GraphQL or offline fallback', async () => {
    await expect(
      updateOrderData(
        { id: 'order-123', status: 'ACCEPTED', carId: 'car-456' },
        condition,
        { allowOfflineQueue: false },
      ),
    ).rejects.toThrow('DIRECT_TRIP_LIFECYCLE_UPDATE_BLOCKED');

    expect(authGraphql).not.toHaveBeenCalled();
    expect(apiKeyGraphql).not.toHaveBeenCalled();
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it('blocks direct Car.orderID writes before any GraphQL or offline fallback', async () => {
    await expect(
      updateDriverCar({ id: 'car-456', orderID: 'order-123' }, { allowOfflineQueue: false }),
    ).rejects.toThrow('DIRECT_CAR_ASSIGNMENT_UPDATE_BLOCKED');

    expect(authGraphql).not.toHaveBeenCalled();
    expect(apiKeyGraphql).not.toHaveBeenCalled();
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it('retries updateOrder with API key when AppSync rejects the Cognito authorization header', async () => {
    authGraphql.mockRejectedValueOnce(new Error('Valid authorization header not provided.'));
    apiKeyGraphql.mockResolvedValueOnce({
      data: {
        updateOrder: input,
      },
    });

    await expect(
      updateOrderData(input, condition, { allowOfflineQueue: false }),
    ).resolves.toEqual(input);

    expect(authGraphql).toHaveBeenCalledTimes(1);
    expect(apiKeyGraphql).toHaveBeenCalledTimes(1);
    expect(apiKeyGraphql).toHaveBeenCalledWith(expect.objectContaining({
      variables: { input, condition },
    }));
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it('retries when AppSync returns the authorization failure in GraphQL errors', async () => {
    authGraphql.mockResolvedValueOnce({
      errors: [{ message: 'Valid authorization header not provided.' }],
    });
    apiKeyGraphql.mockResolvedValueOnce({
      data: {
        updateOrder: input,
      },
    });

    await expect(
      updateOrderData(input, condition, { allowOfflineQueue: false }),
    ).resolves.toEqual(input);

    expect(apiKeyGraphql).toHaveBeenCalledTimes(1);
    expect(mockEnqueue).not.toHaveBeenCalled();
  });

  it('does not hide unrelated resolver failures behind the API key fallback', async () => {
    authGraphql.mockRejectedValueOnce(new Error('Resolver failed'));

    await expect(
      updateOrderData(input, condition, { allowOfflineQueue: false }),
    ).rejects.toThrow('Resolver failed');

    expect(apiKeyGraphql).not.toHaveBeenCalled();
    expect(mockEnqueue).not.toHaveBeenCalled();
  });
});
