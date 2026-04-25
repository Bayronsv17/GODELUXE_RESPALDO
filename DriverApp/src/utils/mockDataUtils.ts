import { Order } from '../types';

export const MOCK_ADDRESSES = [
    'Centro Histórico, Tepic',
    'Plaza Fórum, Tepic',
    'Colonia San Cayetano',
    'La Cantera, Nayarit',
    'Aeropuerto Internacional Tepic',
    'Ciudad del Valle, Tepic',
    'Paseo de la Loma',
    'Catedral de Tepic',
    'Universidad Autónoma de Nayarit',
    'Centro de Arte Contemporáneo',
];

export const MOCK_NAMES = [
    'Juan Pérez', 'María García', 'Carlos López', 'Ana Martínez', 
    'Luis Rodríguez', 'Sofía Hernández', 'Diego Sánchez', 'Lucía Torres'
];

/**
 * Genera una lista de órdenes simuladas para la semana actual.
 */
export function generateMockWeekOrders(userId: string, multiplier: number = 1): Order[] {
    const orders: Order[] = [];
    const now = new Date();
    const dayOfWeek = now.getDay(); // 0 is Sunday, 6 is Saturday
    
    // Generar viajes para los últimos 7 días
    for (let i = 0; i <= 6; i++) {
        const date = new Date(now);
        date.setDate(now.getDate() - i);
        
        // Número aleatorio de viajes por día (0 a 5)
        const numTrips = Math.floor(Math.random() * 6);
        
        for (let t = 0; t < numTrips; t++) {
            const tripDate = new Date(date);
            tripDate.setHours(Math.floor(Math.random() * 14) + 8); // Entre 8am y 10pm
            tripDate.setMinutes(Math.floor(Math.random() * 60));

            const originIdx = Math.floor(Math.random() * MOCK_ADDRESSES.length);
            let destIdx = Math.floor(Math.random() * MOCK_ADDRESSES.length);
            while (destIdx === originIdx) destIdx = Math.floor(Math.random() * MOCK_ADDRESSES.length);

            const baseFare = 35 + Math.random() * 50;
            const finalFare = baseFare * multiplier;

            orders.push({
                id: `mock-${i}-${t}-${Math.random().toString(36).substr(2, 5)}`,
                status: 'COMPLETED',
                passengerUsername: MOCK_NAMES[Math.floor(Math.random() * MOCK_NAMES.length)],
                originAddress: MOCK_ADDRESSES[originIdx],
                destAddress: MOCK_ADDRESSES[destIdx],
                originLat: 0, originLng: 0, destLat: 0, destLng: 0, // No necesarios para la gráfica
                fareTotal: finalFare,
                createdAt: tripDate.toISOString(),
                updatedAt: tripDate.toISOString(),
            } as any);
        }
    }

    return orders.sort((a, b) => new Date(b.createdAt!).getTime() - new Date(a.createdAt!).getTime());
}
