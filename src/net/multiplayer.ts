import type {
  ClientWsMessage,
  RacerTelemetry,
  RoomStatePayload,
  RoomSummary,
  ServerWsMessage,
  VehicleLoadout,
} from '../game/types';

export interface MultiplayerCallbacks {
  onStatusChange: (connected: boolean, clientId: string | null) => void;
  onRoomsUpdate: (rooms: RoomSummary[]) => void;
  onRoomState: (payload: RoomStatePayload) => void;
  onRaceTick: (tick: {
    raceElapsedMs: number;
    countdownSec: number;
    phase: RoomSummary['phase'];
    racers: RacerTelemetry[];
  }) => void;
  onVoiceUpdate: (participantId: string, micActive: boolean, speaking: boolean) => void;
  onRtcSignal: (
    msg:
      | { type: 'rtc:offer'; fromId: string; sdp: RTCSessionDescriptionInit }
      | { type: 'rtc:answer'; fromId: string; sdp: RTCSessionDescriptionInit }
      | { type: 'rtc:ice'; fromId: string; candidate: RTCIceCandidateInit },
  ) => void;
  onError?: (message: string) => void;
}

export class MultiplayerClient {
  private ws: WebSocket | null = null;
  private reconnectTimer: number | null = null;
  private disposed = false;
  private clientId: string | null = null;
  private identity: { name: string; code: string; loadout: VehicleLoadout };
  private callbacks: MultiplayerCallbacks;

  constructor(
    identity: { name: string; code: string; loadout: VehicleLoadout },
    callbacks: MultiplayerCallbacks,
  ) {
    this.identity = identity;
    this.callbacks = callbacks;
  }

  public connect(): void {
    if (this.disposed) return;
    if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
      return;
    }

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;

    try {
      const ws = new WebSocket(url);
      this.ws = ws;

      ws.onopen = () => {
        this.send({
          type: 'hello',
          name: this.identity.name,
          code: this.identity.code,
          loadout: this.identity.loadout,
        });
      };

      ws.onmessage = (event) => {
        let msg: ServerWsMessage;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          return;
        }
        switch (msg.type) {
          case 'welcome':
            this.clientId = msg.clientId;
            this.callbacks.onStatusChange(true, msg.clientId);
            this.callbacks.onRoomsUpdate(msg.rooms);
            break;
          case 'rooms:update':
            this.callbacks.onRoomsUpdate(msg.rooms);
            break;
          case 'room:state':
            this.callbacks.onRoomState(msg.payload);
            break;
          case 'race:tick':
            this.callbacks.onRaceTick({
              raceElapsedMs: msg.raceElapsedMs,
              countdownSec: msg.countdownSec,
              phase: msg.phase,
              racers: msg.racers,
            });
            break;
          case 'voice:update':
            this.callbacks.onVoiceUpdate(msg.participantId, msg.micActive, msg.speaking);
            break;
          case 'rtc:offer':
          case 'rtc:answer':
          case 'rtc:ice':
            this.callbacks.onRtcSignal(msg);
            break;
          case 'error':
            this.callbacks.onError?.(msg.message);
            break;
        }
      };

      ws.onclose = () => {
        this.callbacks.onStatusChange(false, this.clientId);
        if (!this.disposed) {
          this.reconnectTimer = window.setTimeout(() => this.connect(), 2200);
        }
      };

      ws.onerror = () => {
        // Handled cleanly on close/reconnect
      };
    } catch {
      this.callbacks.onStatusChange(false, null);
    }
  }

  public getClientId(): string | null {
    return this.clientId;
  }

  public updateIdentity(name: string, code: string, loadout: VehicleLoadout): void {
    this.identity = { name, code, loadout };
    this.send({ type: 'player:loadout', name, code, loadout });
  }

  public send(msg: ClientWsMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public dispose(): void {
    this.disposed = true;
    if (this.reconnectTimer !== null) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.ws) {
      this.ws.close();
      this.ws = null;
    }
  }
}
