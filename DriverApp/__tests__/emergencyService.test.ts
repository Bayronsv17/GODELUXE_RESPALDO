jest.mock('../src/services/driverApiService', () => ({
  createDriverSOSAlert: jest.fn(),
}));

import { createDriverSOSAlert } from '../src/services/driverApiService';
import { sendSOSAlert } from '../src/services/emergencyService';

const mockedCreateDriverSOSAlert = jest.mocked(createDriverSOSAlert);

describe('emergencyService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(Date, 'now').mockReturnValue(1_800_000_000_000);
    mockedCreateDriverSOSAlert.mockResolvedValue({
      alertId: 'sos:driver:sos-key',
      status: 'PENDING',
      createdAt: '2026-09-03T12:00:00.000Z',
      carId: 'car-1',
      orderId: 'order-1',
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('forwards only trip, Car, and device location evidence to the authenticated API', async () => {
    await sendSOSAlert({
      carId: 'car-1',
      orderId: 'order-1',
      latitude: 21.5,
      longitude: -104.9,
    });

    expect(mockedCreateDriverSOSAlert).toHaveBeenCalledWith({
      carId: 'car-1',
      orderId: 'order-1',
      position: { latitude: 21.5, longitude: -104.9 },
      idempotencyKey: expect.stringMatching(/^sos:car-1:1800000000000:\d+$/),
    });
  });

  it('omits an incomplete location instead of blocking the emergency alert', async () => {
    await sendSOSAlert({ carId: 'car-1', latitude: 21.5, longitude: null });

    expect(mockedCreateDriverSOSAlert).toHaveBeenCalledWith(expect.objectContaining({
      carId: 'car-1',
      position: null,
    }));
  });
});
