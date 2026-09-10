jest.mock('../env', () => ({
  config: {
    DRIVER_API_URL: 'https://driver.example.test/api',
    REST_GEO_BASE_URL: 'https://geo.example.test',
    STRIPE_PUBLISHABLE_KEY: 'pk_test_123456',
  },
}));

import { APP_CONFIG } from '../appConfig';

describe('APP_CONFIG REST API contract', () => {
  it('exposes only the canonical driver URL', () => {
    expect(APP_CONFIG.REST_API.DRIVER_BASE_URL).toBe('https://driver.example.test/api');
    expect(APP_CONFIG.REST_API).not.toHaveProperty('MAIN_BASE_URL');
    expect(APP_CONFIG.REST_API.GEO_BASE_URL).toBe('https://geo.example.test');
  });
});
