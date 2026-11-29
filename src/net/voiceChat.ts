import type { ClientWsMessage } from '../game/types';

export type VoiceMode = 'ptt' | 'open';

export interface VoiceStatusSnapshot {
  micReady: boolean;
  muted: boolean;
  deafened: boolean;
  mode: VoiceMode;
  pttHeld: boolean;
  speaking: boolean;
  inputLevel: number; // 0..1
  peerCount: number;
  error: string | null;
}

const RTC_CONFIG: RTCConfiguration = {
  iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
};

export class VoiceChatManager {
  private localStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private levelBuffer: Uint8Array<ArrayBuffer> | null = null;
  private levelInterval: number | null = null;

  private peers = new Map<string, RTCPeerConnection>();
  private remoteAudios = new Map<string, HTMLAudioElement>();

  private muted = true;
  private deafened = false;
  private mode: VoiceMode = 'ptt';
  private pttHeld = false;
  private speaking = false;
  private inputLevel = 0;
  private error: string | null = null;

  private sendSignal: (msg: ClientWsMessage) => void;
  private onStatus: (snapshot: VoiceStatusSnapshot) => void;

  constructor(
    sendSignal: (msg: ClientWsMessage) => void,
    onStatus: (snapshot: VoiceStatusSnapshot) => void,
  ) {
    this.sendSignal = sendSignal;
    this.onStatus = onStatus;
  }

  public getSnapshot(): VoiceStatusSnapshot {
    return {
      micReady: this.localStream !== null,
      muted: this.muted,
      deafened: this.deafened,
      mode: this.mode,
      pttHeld: this.pttHeld,
      speaking: this.speaking,
      inputLevel: this.inputLevel,
      peerCount: this.peers.size,
      error: this.error,
    };
  }

  private emitStatus(): void {
    this.onStatus(this.getSnapshot());
  }

  private syncTrackEnabled(): void {
    const transmitting = !this.muted && (this.mode === 'open' || this.pttHeld);
    if (this.localStream) {
      this.localStream.getAudioTracks().forEach((track) => {
        track.enabled = transmitting;
      });
    }
    if (!transmitting && this.speaking) {
      this.speaking = false;
      this.inputLevel = 0;
    }
    this.sendSignal({
      type: 'voice:state',
      micActive: this.localStream !== null && !this.muted,
      speaking: this.speaking,
    });
    this.emitStatus();
  }

  public async enableMic(): Promise<boolean> {
    if (this.localStream) {
      this.muted = false;
      this.syncTrackEnabled();
      return true;
    }
    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      this.error = 'Microphone API unavailable in this browser context.';
      this.emitStatus();
      return false;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
        video: false,
      });
      this.localStream = stream;
      this.error = null;
      this.muted = false;

      // Attach local tracks to any already-open peer connections
      for (const pc of this.peers.values()) {
        stream.getAudioTracks().forEach((track) => {
          const already = pc.getSenders().some((s) => s.track?.id === track.id);
          if (!already) pc.addTrack(track, stream);
        });
      }

      // Start real-time voice activity level meter via Web Audio AnalyserNode
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        const ctx = new AudioCtx();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        this.audioCtx = ctx;
        this.analyser = analyser;
        this.levelBuffer = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));

        this.levelInterval = window.setInterval(() => {
          if (!this.analyser || !this.levelBuffer) return;
          const transmitting = !this.muted && (this.mode === 'open' || this.pttHeld);
          if (!transmitting) {
            if (this.inputLevel > 0 || this.speaking) {
              this.inputLevel = 0;
              this.speaking = false;
              this.sendSignal({ type: 'voice:state', micActive: !this.muted, speaking: false });
              this.emitStatus();
            }
            return;
          }
          this.analyser.getByteFrequencyData(this.levelBuffer);
          let sum = 0;
          for (let i = 0; i < this.levelBuffer.length; i++) sum += this.levelBuffer[i];
          const avg = sum / (this.levelBuffer.length * 140);
          const nextLevel = Math.min(1, avg);
          const nowSpeaking = nextLevel > 0.08;
          const changed = nowSpeaking !== this.speaking || Math.abs(nextLevel - this.inputLevel) > 0.05;
          this.inputLevel = nextLevel;
          if (nowSpeaking !== this.speaking) {
            this.speaking = nowSpeaking;
            this.sendSignal({ type: 'voice:state', micActive: true, speaking: nowSpeaking });
          }
          if (changed) this.emitStatus();
        }, 120);
      }

      this.syncTrackEnabled();
      return true;
    } catch {
      this.error = 'Microphone permission declined or no audio input device found.';
      this.muted = true;
      this.emitStatus();
      return false;
    }
  }

  public toggleMute(): void {
    if (!this.localStream) {
      void this.enableMic();
      return;
    }
    this.muted = !this.muted;
    this.syncTrackEnabled();
  }

  public toggleDeafen(): void {
    this.deafened = !this.deafened;
    for (const audio of this.remoteAudios.values()) {
      audio.muted = this.deafened;
    }
    this.emitStatus();
  }

  public setMode(mode: VoiceMode): void {
    this.mode = mode;
    this.syncTrackEnabled();
  }

  public setPttHeld(held: boolean): void {
    if (this.pttHeld === held) return;
    this.pttHeld = held;
    if (held && !this.localStream && !this.error) {
      void this.enableMic();
    }
    this.syncTrackEnabled();
  }

  public async connectToPeers(localId: string, participantIds: string[]): Promise<void> {
    const activeSet = new Set(participantIds.filter((id) => id !== localId));

    // Close connections for peers who left the room
    for (const [peerId, pc] of this.peers.entries()) {
      if (!activeSet.has(peerId)) {
        pc.close();
        this.peers.delete(peerId);
        const audio = this.remoteAudios.get(peerId);
        if (audio) {
          audio.srcObject = null;
          this.remoteAudios.delete(peerId);
        }
      }
    }

    // Deterministic initiator: higher clientId creates WebRTC offer
    for (const peerId of activeSet) {
      if (!this.peers.has(peerId) && localId > peerId) {
        const pc = this.createPeerConnection(peerId);
        try {
          const offer = await pc.createOffer({ offerToReceiveAudio: true });
          await pc.setLocalDescription(offer);
          this.sendSignal({ type: 'rtc:offer', targetId: peerId, sdp: offer });
        } catch {
          // Ignore signaling race
        }
      }
    }
    this.emitStatus();
  }

  public async handleSignal(
    msg:
      | { type: 'rtc:offer'; fromId: string; sdp: RTCSessionDescriptionInit }
      | { type: 'rtc:answer'; fromId: string; sdp: RTCSessionDescriptionInit }
      | { type: 'rtc:ice'; fromId: string; candidate: RTCIceCandidateInit },
  ): Promise<void> {
    try {
      if (msg.type === 'rtc:offer') {
        const pc = this.peers.get(msg.fromId) ?? this.createPeerConnection(msg.fromId);
        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        this.sendSignal({ type: 'rtc:answer', targetId: msg.fromId, sdp: answer });
      } else if (msg.type === 'rtc:answer') {
        const pc = this.peers.get(msg.fromId);
        if (pc) {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        }
      } else if (msg.type === 'rtc:ice') {
        const pc = this.peers.get(msg.fromId);
        if (pc && msg.candidate) {
          await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
        }
      }
    } catch {
      // Ignore transient ICE negotiation errors
    }
  }

  private createPeerConnection(peerId: string): RTCPeerConnection {
    const pc = new RTCPeerConnection(RTC_CONFIG);
    this.peers.set(peerId, pc);

    if (this.localStream) {
      this.localStream.getAudioTracks().forEach((track) => {
        pc.addTrack(track, this.localStream!);
      });
    }

    pc.onicecandidate = (e) => {
      if (e.candidate) {
        this.sendSignal({
          type: 'rtc:ice',
          targetId: peerId,
          candidate: e.candidate.toJSON(),
        });
      }
    };

    pc.ontrack = (e) => {
      const stream = e.streams[0];
      if (!stream) return;
      let audio = this.remoteAudios.get(peerId);
      if (!audio) {
        audio = new Audio();
        audio.autoplay = true;
        audio.muted = this.deafened;
        this.remoteAudios.set(peerId, audio);
      }
      audio.srcObject = stream;
      void audio.play().catch(() => {});
    };

    pc.onconnectionstatechange = () => {
      if (pc.connectionState === 'failed' || pc.connectionState === 'closed') {
        this.peers.delete(peerId);
        this.emitStatus();
      }
    };

    return pc;
  }

  public disconnectAllPeers(): void {
    for (const pc of this.peers.values()) pc.close();
    this.peers.clear();
    for (const audio of this.remoteAudios.values()) audio.srcObject = null;
    this.remoteAudios.clear();
    this.emitStatus();
  }

  public dispose(): void {
    this.disconnectAllPeers();
    if (this.levelInterval !== null) {
      clearInterval(this.levelInterval);
      this.levelInterval = null;
    }
    if (this.localStream) {
      this.localStream.getTracks().forEach((t) => t.stop());
      this.localStream = null;
    }
    if (this.audioCtx) {
      void this.audioCtx.close();
      this.audioCtx = null;
    }
  }
}
