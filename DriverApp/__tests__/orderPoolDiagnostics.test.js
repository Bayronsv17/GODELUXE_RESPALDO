const {
  paginateOrders,
  redact,
  summarizeOrders,
} = require('../scripts/order-pool-diagnostics.cjs');

describe('order pool diagnostic command', () => {
  it('continues pagination when the first filtered page is empty', async () => {
    const fetchPage = jest
      .fn()
      .mockResolvedValueOnce({ items: [], nextToken: 'page-2' })
      .mockResolvedValueOnce({
        items: [
          { id: 'order-1', status: 'PENDING', type: 'Go Deluxe', carId: null },
        ],
        nextToken: null,
      });

    const result = await paginateOrders(fetchPage);

    expect(fetchPage).toHaveBeenNthCalledWith(1, null);
    expect(fetchPage).toHaveBeenNthCalledWith(2, 'page-2');
    expect(result).toMatchObject({ pagesScanned: 2, truncated: false });
    expect(result.items).toHaveLength(1);
  });

  it('summarizes pending, recent, status and type counts', () => {
    const now = Date.parse('2026-07-15T12:00:00.000Z');
    const summary = summarizeOrders(
      [
        {
          id: 'new',
          status: 'PENDING',
          type: 'Go Deluxe',
          carId: null,
          createdAt: '2026-07-15T11:00:00.000Z',
        },
        {
          id: 'old',
          status: 'COMPLETED',
          type: 'Go Crew',
          carId: 'car-1',
          createdAt: '2026-07-10T11:00:00.000Z',
        },
      ],
      { recentHours: 24, orderId: 'new', now },
    );

    expect(summary).toMatchObject({
      totalOrders: 2,
      pendingCount: 1,
      createdRecently: 1,
      watchedOrder: {
        id: 'new',
        status: 'PENDING',
        type: 'Go Deluxe',
        carId: null,
      },
    });
    expect(summary.byStatus).toEqual(
      expect.arrayContaining([
        { name: 'PENDING', count: 1 },
        { name: 'COMPLETED', count: 1 },
      ]),
    );
  });

  it('never exposes credentials in report output', () => {
    const apiKey = 'da2-abcdefghijklmnopqrstuvwxyz';
    const jwt = `Bearer ${apiKey}`;
    const fcmToken =
      'abcdefghijklmnopqrst:ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
    const output = JSON.stringify(
      redact({ apiKey, jwt, fcmToken, message: jwt }),
    );

    expect(output).not.toContain(apiKey);
    expect(output).not.toContain(fcmToken);
  });
});
