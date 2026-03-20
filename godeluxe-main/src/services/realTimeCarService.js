// Servicio para conectar con WebSocket y obtener datos de coches en tiempo real
let socket = null;
let reconnectAttempts = 0;
const MAX_RECONNECT_ATTEMPTS = 5;
const RECONNECT_DELAY = 3000;

export const initializeRealTimeConnection = (serverUrl, onCarsUpdate) => {
  try {
    // Conectar al servidor WebSocket
    socket = new WebSocket(serverUrl);

    socket.onopen = () => {
      console.log('✅ Conectado al servidor WebSocket');
      reconnectAttempts = 0;
    };

    socket.onmessage = (event) => {
      try {
        const data = JSON.parse(event.data);
        
        // Si los datos contienen coches actualizados
        if (data.type === 'CARS_UPDATE' && data.cars) {
          console.log('📍 Coches actualizados:', data.cars);
          onCarsUpdate(data.cars);
        }
      } catch (error) {
        console.error('Error procesando datos del WebSocket:', error);
      }
    };

    socket.onerror = (error) => {
      console.error('❌ Error en WebSocket:', error);
    };

    socket.onclose = () => {
      console.log('⚠️ Desconectado del servidor');
      attemptReconnect(serverUrl, onCarsUpdate);
    };
  } catch (error) {
    console.error('Error al inicializar WebSocket:', error);
  }
};

// Reconexión automática
const attemptReconnect = (serverUrl, onCarsUpdate) => {
  if (reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
    reconnectAttempts++;
    console.log(`🔄 Intentando reconectar... (${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`);
    
    setTimeout(() => {
      initializeRealTimeConnection(serverUrl, onCarsUpdate);
    }, RECONNECT_DELAY);
  } else {
    console.error('❌ No se pudo reconectar después de varios intentos');
  }
};

// Desconectar del servidor
export const disconnectRealTimeConnection = () => {
  if (socket) {
    socket.close();
    socket = null;
    console.log('✅ Desconectado manualmente');
  }
};

// Enviar mensaje al servidor (opcional)
export const sendMessage = (message) => {
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
  }
};

// Obtener estado de la conexión
export const isConnected = () => {
  return socket && socket.readyState === WebSocket.OPEN;
};
