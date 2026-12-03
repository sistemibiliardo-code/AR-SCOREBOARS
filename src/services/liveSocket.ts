import { getApiBaseUrl } from './deviceService';

type MessageHandler = (type: string, data: any) => void;

let ws: WebSocket | null = null;
let currentMatchCode: string | null = null;
let handlers: MessageHandler[] = [];
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let intentionalClose = false;

function getWsUrl(): string {
  // Stesso host dell'API, ma protocollo ws/wss e path /ws
  const apiUrl = getApiBaseUrl(); // es. https://arbilliardsapp.com
  const wsProtocol = apiUrl.startsWith('https') ? 'wss' : 'ws';
  const host = apiUrl.replace(/^https?:\/\//, '');
  return `${wsProtocol}://${host}/ws`;
}

export function onLiveMessage(handler: MessageHandler) {
  handlers.push(handler);
  return () => {
    handlers = handlers.filter(h => h !== handler);
  };
}

function notifyHandlers(type: string, data: any) {
  handlers.forEach(h => h(type, data));
}

export function connectLive(matchCode: string) {
  currentMatchCode = matchCode;
  intentionalClose = false;
  openSocket();
}

function openSocket() {
  if (!currentMatchCode) return;

  try {
    ws = new WebSocket(getWsUrl());
  } catch {
    scheduleReconnect();
    return;
  }

  ws.onopen = () => {
    if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
    sendMessage('join', { matchCode: currentMatchCode });
  };

  ws.onmessage = (event) => {
    try {
      const msg = JSON.parse(event.data as string);
      notifyHandlers(msg.type, msg.data);
    } catch {}
  };

  ws.onclose = () => {
    if (!intentionalClose) scheduleReconnect();
  };

  ws.onerror = () => {
    // onclose scatterà comunque subito dopo, il retry parte da lì
  };
}

function scheduleReconnect() {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (currentMatchCode && !intentionalClose) openSocket();
  }, 3000);
}

export function sendMessage(type: string, data: any) {
  if (!ws || ws.readyState !== WebSocket.OPEN) return; // fire-and-forget: se non connesso, si perde questo update, il prossimo la aggiornerà
  try {
    ws.send(JSON.stringify({ type, data: { matchCode: currentMatchCode, ...data } }));
  } catch {}
}

export function sendScoreUpdate(fields: {
  player1_name?: string;
  player2_name?: string;
  score1?: number;
  score2?: number;
  matches1?: number;
  matches2?: number;
  timer_seconds?: number;
  timerRunning?: boolean;
  status?: string;
}) {
  sendMessage('update', fields);
}

export function endLiveSession() {
  sendMessage('end_session', {});
}

export function disconnectLive() {
  intentionalClose = true;
  if (reconnectTimer) { clearTimeout(reconnectTimer); reconnectTimer = null; }
  if (ws) {
    try { ws.close(); } catch {}
    ws = null;
  }
  currentMatchCode = null;
}
