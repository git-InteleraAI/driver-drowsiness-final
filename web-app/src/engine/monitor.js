/**
 * monitor.js
 *
 * Full JavaScript port of StableFatigueMonitor from Python (stable_fatigue_monitor.py).
 * Now at full feature parity with the local Python app, including:
 *
 *  ✅ EMA smoothing for EAR and MAR
 *  ✅ Eye state hysteresis (OPEN / CLOSED / UNKNOWN)
 *  ✅ PERCLOS over a 30-second rolling window (matched to Python config)
 *  ✅ Two-tier PERCLOS — WARNING @ 32%, HIGH RISK @ 42%
 *  ✅ Yawn state machine with min-frame confirmation
 *  ✅ Rolling 60-second yawn counter (WARNING @ 3, HIGH RISK @ 4)
 *  ✅ NO FACE grace period before triggering "NO FACE" status
 *  ✅ LOW LIGHT detection from frame brightness
 *  ✅ Alert hold logic (prevents flicker when status flips back to NORMAL)
 *  ✅ Normal recovery period (must be stable before de-escalating)
 *  ✅ Posture-based override (FALLEN → HIGH RISK, SLUMP → WARNING)
 *  ✅ Blink frequency tracking (BPM over 60s)
 */

export class StabilityMonitor {
  constructor(config = {}) {
    this.fps = config.fps || 30;

    // ---------------------------------------------------------
    // EMA smoothing alphas (match Python config)
    // ---------------------------------------------------------
    this.earAlpha = config.earAlpha || 0.18;
    this.marAlpha = config.marAlpha || 0.18;

    // ---------------------------------------------------------
    // Eye thresholds (match Python config)
    // ---------------------------------------------------------
    this.earClosedThreshold = config.earClosedThreshold || 0.200;
    this.earOpenThreshold   = config.earOpenThreshold   || 0.230;

    // Eye timing thresholds (seconds)
    this.eyeWarningSeconds = config.eyeWarningSeconds || 1.00;
    this.eyeSleepSeconds   = config.eyeSleepSeconds   || 2.00;

    // ---------------------------------------------------------
    // Mouth / Yawn settings (match Python config)
    // ---------------------------------------------------------
    this.marYawnStartThreshold = config.marYawnStartThreshold || 0.42;
    this.marYawnEndThreshold   = config.marYawnEndThreshold   || 0.30;
    this.yawnMinFrames         = config.yawnMinFrames         || 15;
    this.yawnWindowSeconds     = config.yawnWindowSeconds     || 60;
    this.yawnWarningCount      = config.yawnWarningCount      || 3;
    this.yawnHighRiskCount     = config.yawnHighRiskCount     || 4;

    // ---------------------------------------------------------
    // PERCLOS settings (match Python config)
    // ---------------------------------------------------------
    const perclosWindowSeconds    = config.perclosWindowSeconds    || 30;
    this.perclosWindowSize        = Math.round(this.fps * perclosWindowSeconds); // 900 frames @ 30fps
    this.perclosWarningThreshold  = config.perclosWarningThreshold  || 32.0;
    this.perclosHighRiskThreshold = config.perclosHighRiskThreshold || 42.0;

    // ---------------------------------------------------------
    // NO FACE grace period (match Python config)
    // ---------------------------------------------------------
    this.noFaceGraceSeconds = config.noFaceGraceSeconds || 2.0;
    this.noFaceGraceFrames  = Math.round(this.noFaceGraceSeconds * this.fps);

    // ---------------------------------------------------------
    // Low-light settings (match Python config)
    // ---------------------------------------------------------
    this.lowLightThreshold    = config.lowLightThreshold    || 55;
    this.lowLightGraceFrames  = Math.round(0.8 * this.fps); // ~0.8s grace

    // ---------------------------------------------------------
    // Alert stability — anti-flicker (match Python config)
    // ---------------------------------------------------------
    this.alertHoldSeconds      = config.alertHoldSeconds      || 2.5;
    this.normalRecoverySeconds = config.normalRecoverySeconds || 3.0;

    // ---------------------------------------------------------
    // Runtime state
    // ---------------------------------------------------------
    this.smoothEar = null;
    this.smoothMar = null;

    // Eye state
    this.eyeState        = "OPEN";
    this.closedEyeFrames = 0;

    // Yawn state machine
    this.inYawn               = false;
    this.yawnCandidateFrames  = 0;
    this.mouthState           = "CLOSED";
    this.yawnTimestamps       = []; // millisecond timestamps within rolling window

    // Face and lighting counters
    this.noFaceFrames    = 0;
    this.lowLightFrames  = 0;

    // PERCLOS ring buffer
    this.eyeStateHistory = new Array(this.perclosWindowSize).fill(0);
    this.historyPointer  = 0;

    // Blink frequency tracking
    this.blinkHistory    = []; // millisecond timestamps
    this.lastBlinkTime   = 0;
    this.isBlinkActive   = false;

    // Alert stability state
    this.currentStatus      = "NORMAL";
    this.currentReason      = "Driver appears normal";
    this.lastNonNormalTime  = 0; // seconds
    this.holdUntil          = 0; // seconds
  }

  // ---------------------------------------------------------
  // Exponential Moving Average
  // ---------------------------------------------------------
  ema(oldVal, newVal, alpha) {
    if (newVal === null || newVal === undefined) return oldVal;
    if (oldVal === null) return newVal;
    return alpha * newVal + (1.0 - alpha) * oldVal;
  }

  // ---------------------------------------------------------
  // Face presence tracking
  // ---------------------------------------------------------
  updateFacePresence(faceDetected) {
    if (faceDetected) {
      this.noFaceFrames = 0;
    } else {
      this.noFaceFrames++;
    }
  }

  // ---------------------------------------------------------
  // Lighting tracker
  // ---------------------------------------------------------
  updateLighting(brightness) {
    if (brightness !== null && brightness !== undefined) {
      if (brightness < this.lowLightThreshold) {
        this.lowLightFrames++;
      } else {
        this.lowLightFrames = 0;
      }
    }
  }

  // ---------------------------------------------------------
  // Eye update with EMA + hysteresis
  // ---------------------------------------------------------
  _updateEye(rawEar) {
    this.smoothEar = this.ema(this.smoothEar, rawEar, this.earAlpha);
    if (this.smoothEar === null) return "UNKNOWN";

    if (this.eyeState !== "CLOSED") {
      if (this.smoothEar < this.earClosedThreshold) this.eyeState = "CLOSED";
    } else {
      if (this.smoothEar > this.earOpenThreshold) this.eyeState = "OPEN";
    }

    if (this.eyeState === "CLOSED") {
      this.closedEyeFrames++;
    } else {
      this.closedEyeFrames = 0;
    }

    return this.eyeState;
  }

  // ---------------------------------------------------------
  // Mouth / Yawn state machine
  // ---------------------------------------------------------
  _updateMouth(rawMar) {
    this.smoothMar = this.ema(this.smoothMar, rawMar, this.marAlpha);
    if (this.smoothMar === null) return;

    if (this.smoothMar >= this.marYawnStartThreshold) {
      this.yawnCandidateFrames++;
      this.mouthState = "WIDE OPEN";
      if (this.yawnCandidateFrames >= this.yawnMinFrames) {
        this.inYawn = true;
      }
    } else if (this.smoothMar <= this.marYawnEndThreshold) {
      this.mouthState = "CLOSED";
      if (this.inYawn) {
        // Confirmed yawn — log timestamp in rolling window
        this.yawnTimestamps.push(Date.now());
      }
      this.inYawn              = false;
      this.yawnCandidateFrames = 0;
    } else {
      this.mouthState = "OPEN";
    }

    this._cleanupOldYawns();
  }

  _cleanupOldYawns() {
    const cutoffMs = Date.now() - this.yawnWindowSeconds * 1000;
    this.yawnTimestamps = this.yawnTimestamps.filter(t => t > cutoffMs);
  }

  getRecentYawnCount() {
    this._cleanupOldYawns();
    return this.yawnTimestamps.length;
  }

  getClosedEyeDuration() {
    return this.closedEyeFrames / this.fps;
  }

  // ---------------------------------------------------------
  // Main per-frame update — mirrors Python main.py loop
  // Called from Scanner.jsx on every processed frame.
  //
  // metrics: { ear, mar, posture, brightness }
  // ---------------------------------------------------------
  update(metrics) {
    const { ear = 0, mar = 0, posture = null, brightness = null } = metrics;
    const nowMs = Date.now();

    // 1. Lighting
    this.updateLighting(brightness);

    // 2. Face presence
    const faceDetected = ear > 0;
    this.updateFacePresence(faceDetected);

    // 3. Blink frequency tracking
    if (ear > 0 && ear < 0.18 && !this.isBlinkActive) {
      this.isBlinkActive = true;
      if (nowMs - this.lastBlinkTime > 250) { // debounce: max ~4 blinks/sec
        this.blinkHistory.push(nowMs);
        this.lastBlinkTime = nowMs;
      }
    } else if (ear > 0.22) {
      this.isBlinkActive = false;
    }
    // Prune blinks older than 60 seconds
    const sixtySecsAgo = nowMs - 60000;
    this.blinkHistory = this.blinkHistory.filter(t => t > sixtySecsAgo);
    const bpm = this.blinkHistory.length;

    // 4. Eye state and PERCLOS ring buffer
    if (ear > 0) {
      this._updateEye(ear);
    } else {
      // Lost tracking — mark as UNKNOWN but don't freeze closed frames
      this.eyeState        = "UNKNOWN";
      this.closedEyeFrames = 0;
      this.smoothEar       = this.ema(this.smoothEar, 0, this.earAlpha);
    }

    this.eyeStateHistory[this.historyPointer] = (this.eyeState === "CLOSED") ? 1 : 0;
    this.historyPointer = (this.historyPointer + 1) % this.perclosWindowSize;

    // 5. Mouth / Yawn
    if (mar > 0) {
      this._updateMouth(mar);
    } else {
      this.smoothMar = this.ema(this.smoothMar, 0, this.marAlpha);
    }

    return this._evaluate(posture, bpm);
  }

  // ---------------------------------------------------------
  // Evaluate fatigue status — mirrors Python evaluate()
  // Priority order matches Python StableFatigueMonitor.evaluate()
  // ---------------------------------------------------------
  _evaluate(posture, bpm) {
    const nowSec          = Date.now() / 1000;
    const closedEyeDuration = this.getClosedEyeDuration();
    const recentYawns       = this.getRecentYawnCount();

    const closedFramesInWindow = this.eyeStateHistory.reduce((a, b) => a + b, 0);
    const perclos = (closedFramesInWindow / this.perclosWindowSize) * 100;

    // ---- Determine candidate status (same priority as Python) ----
    let candidateStatus = "NORMAL";
    let candidateReason = "Driver appears normal";

    if (this.noFaceFrames > this.noFaceGraceFrames) {
      // Face lost beyond grace window
      candidateStatus = "NO FACE";
      candidateReason = "Face not clearly visible";

    } else if (this.lowLightFrames > this.lowLightGraceFrames) {
      // Scene too dark for reliable analysis
      candidateStatus = "LOW LIGHT";
      candidateReason = "Scene is too dark for reliable analysis";

    } else {
      // --- Priority 1: Physical posture collapse ---
      if (posture && posture.state && posture.state !== "NORMAL") {
        if (posture.state.includes("FALLEN")) {
          candidateStatus = "HIGH RISK";
          candidateReason = `Driver ${posture.state.toLowerCase().replace('fallen', 'collapsed')}`;
        } else {
          candidateStatus = "WARNING";
          candidateReason = `Posture: ${posture.state}`;
        }

      // --- Priority 2: Extended eye closure / micro-sleep ---
      } else if (closedEyeDuration >= this.eyeSleepSeconds) {
        candidateStatus = "HIGH RISK";
        candidateReason = "Eyes closed for too long";

      // --- Priority 3: PERCLOS HIGH RISK ---
      } else if (perclos >= this.perclosHighRiskThreshold) {
        candidateStatus = "HIGH RISK";
        candidateReason = "Very high PERCLOS — extreme fatigue";

      // --- Priority 4: Frequent yawning + prolonged closure ---
      } else if (recentYawns >= this.yawnHighRiskCount && closedEyeDuration >= 0.5) {
        candidateStatus = "HIGH RISK";
        candidateReason = "Frequent yawning with prolonged eye closure";

      // --- Priority 5: Eye closure WARNING ---
      } else if (closedEyeDuration >= this.eyeWarningSeconds) {
        candidateStatus = "WARNING";
        candidateReason = "Eyes closing slowly / prolonged closure";

      // --- Priority 6: PERCLOS WARNING ---
      } else if (perclos >= this.perclosWarningThreshold) {
        candidateStatus = "WARNING";
        candidateReason = "PERCLOS is elevated";

      // --- Priority 7: Yawn count WARNING ---
      } else if (recentYawns >= this.yawnWarningCount) {
        candidateStatus = "WARNING";
        candidateReason = "Frequent yawning detected";
      }
    }

    // ---- Alert hold / normal recovery logic (anti-flicker) ----
    const severityMap = { "NORMAL": 0, "LOW LIGHT": 0, "NO FACE": 0, "WARNING": 1, "HIGH RISK": 2 };
    const currentLevel   = severityMap[this.currentStatus]   ?? 0;
    const candidateLevel = severityMap[candidateStatus]       ?? 0;

    if (candidateLevel > currentLevel) {
      // Immediate escalation
      this.currentStatus     = candidateStatus;
      this.currentReason     = candidateReason;
      this.lastNonNormalTime = nowSec;
      this.holdUntil         = nowSec + this.alertHoldSeconds;

    } else if (currentLevel > 0 && nowSec < this.holdUntil) {
      // Hold the current alert — do not de-escalate yet
      // (prevents rapid flicker during brief eye-open moments)

    } else if (candidateLevel === 0 && currentLevel > 0) {
      // De-escalate only after sufficient stable normal period
      if ((nowSec - this.lastNonNormalTime) >= this.normalRecoverySeconds) {
        this.currentStatus = candidateStatus;
        this.currentReason = candidateReason;
      }

    } else {
      // Normal transition
      this.currentStatus = candidateStatus;
      this.currentReason = candidateReason;
      if (candidateLevel > 0) {
        this.lastNonNormalTime = nowSec;
      }
    }

    return {
      status:           this.currentStatus,
      reason:           this.currentReason,
      smoothEar:        this.smoothEar  || 0,
      smoothMar:        this.smoothMar  || 0,
      eyeState:         this.eyeState,
      mouthState:       this.mouthState,
      closedEyeDuration,
      recentYawns,
      perclos,
      bpm,
    };
  }
}
