/**
 * drowsinessDetector.ts
 * 
 * TypeScript port of the core Driver Drowsiness Detection algorithm.
 * Integrates EAR calculation, MAR calculation, Head Posture estimation,
 * and the StabilityMonitor state evaluator for real-time mobile tracking.
 */

export interface Point2D {
  x: number;
  y: number;
}

export interface PostureMetrics {
  headHeightRatio: number;
  horizontalOffsetRatio: number;
  yaw: number;
  state: "NORMAL" | "FRONT SLUMP" | "LEFT SLUMP" | "RIGHT SLUMP" | "FALLEN FORWARD" | "FALLEN LEFT" | "FALLEN RIGHT";
}

export interface DetectorResult {
  status: "NORMAL" | "WARNING" | "HIGH RISK";
  reason: string;
  smoothEar: number;
  smoothMar: number;
  closedSeconds: number;
  yawnSeconds: number;
  bpm: number; // Blinks Per Minute
  perclos: number; // Percentage Eye Closure
}

// -------------------------------------------------------------
// Core Math Calculations
// -------------------------------------------------------------

export function euclideanDistance(p1: Point2D, p2: Point2D): number {
  return Math.sqrt(Math.pow(p1.x - p2.x, 2) + Math.pow(p1.y - p2.y, 2));
}

export function computeEAR(eyePoints: Point2D[]): number {
  if (!eyePoints || eyePoints.length !== 6) return 0.0;
  const [p1, p2, p3, p4, p5, p6] = eyePoints;
  const v1 = euclideanDistance(p2, p6);
  const v2 = euclideanDistance(p3, p5);
  const h = euclideanDistance(p1, p4);
  if (h === 0) return 0.0;
  return (v1 + v2) / (2.0 * h);
}

export function computeMAR(mouthPoints: Point2D[]): number {
  if (!mouthPoints || mouthPoints.length !== 6) return 0.0;
  const [leftCorner, upperOuter, upperInner, rightCorner, lowerInner, lowerOuter] = mouthPoints;
  const h = euclideanDistance(leftCorner, rightCorner);
  if (h === 0) return 0.0;
  const v1 = euclideanDistance(upperOuter, lowerOuter);
  const v2 = euclideanDistance(upperInner, lowerInner);
  return (v1 + v2) / (2.0 * h);
}

export function estimatePosture(nose: Point2D, leftShoulder: Point2D, rightShoulder: Point2D): PostureMetrics | null {
  if (!nose || !leftShoulder || !rightShoulder) return null;

  const shoulderMidX = (leftShoulder.x + rightShoulder.x) / 2.0;
  const shoulderMidY = (leftShoulder.y + rightShoulder.y) / 2.0;
  const shoulderWidth = euclideanDistance(leftShoulder, rightShoulder);

  if (shoulderWidth < 0.01) return null;

  // Positive means head is above shoulders
  const headHeightRatio = (shoulderMidY - nose.y) / shoulderWidth;
  // Head horizontal shift relative to shoulder center
  const horizontalOffsetRatio = (nose.x - shoulderMidX) / shoulderWidth;
  
  // Head Yaw estimate in degrees
  const yaw = horizontalOffsetRatio * 20.0; 

  let state: PostureMetrics["state"] = "NORMAL";
  if (headHeightRatio < 0.05) state = "FALLEN FORWARD";
  else if (headHeightRatio < 0.16) state = "FRONT SLUMP";
  else if (horizontalOffsetRatio <= -0.35) state = "FALLEN RIGHT";
  else if (horizontalOffsetRatio >= 0.35) state = "FALLEN LEFT";
  else if (horizontalOffsetRatio <= -0.18) state = "RIGHT SLUMP";
  else if (horizontalOffsetRatio >= 0.18) state = "LEFT SLUMP";

  return {
    headHeightRatio,
    horizontalOffsetRatio,
    yaw,
    state
  };
}

// Landmark Indices standard mappings (MediaPipe Face Mesh)
export const LANDMARK_INDICES = {
  LEFT_EYE: [33, 160, 158, 133, 153, 144],
  RIGHT_EYE: [362, 385, 387, 263, 373, 380],
  MOUTH: [61, 13, 81, 291, 178, 14]
};

// -------------------------------------------------------------
// Drowsiness Monitor State Machine
// -------------------------------------------------------------

export class DrowsinessMonitor {
  private fps: number;
  private earAlpha: number;
  private marAlpha: number;
  private earClosedThreshold: number;
  private earOpenThreshold: number;
  private marYawnThreshold: number;
  private eyeWarningSeconds: number;
  private eyeSleepSeconds: number;

  private smoothEar: number | null = null;
  private smoothMar: number | null = null;
  private eyeState: "OPEN" | "CLOSED" | "UNKNOWN" = "OPEN";
  private closedEyeFrames: number = 0;
  private yawnFrames: number = 0;

  private blinkHistory: number[] = [];
  private lastBlinkTime: number = 0;
  private isBlinkActive: boolean = false;

  private perclosWindowSize: number;
  private eyeStateHistory: number[];
  private historyPointer: number = 0;

  constructor(config: {
    fps?: number;
    earAlpha?: number;
    marAlpha?: number;
    earClosedThreshold?: number;
    earOpenThreshold?: number;
    marYawnThreshold?: number;
    eyeWarningSeconds?: number;
    eyeSleepSeconds?: number;
  } = {}) {
    this.fps = config.fps || 30;
    this.earAlpha = config.earAlpha || 0.25;
    this.marAlpha = config.marAlpha || 0.20;
    
    this.earClosedThreshold = config.earClosedThreshold || 0.22;
    this.earOpenThreshold = config.earOpenThreshold || 0.26;
    this.marYawnThreshold = config.marYawnThreshold || 0.38;
    
    this.eyeWarningSeconds = config.eyeWarningSeconds || 0.40;
    this.eyeSleepSeconds = config.eyeSleepSeconds || 1.00;
    
    this.perclosWindowSize = this.fps * 5; // 5-second sliding window
    this.eyeStateHistory = new Array(this.perclosWindowSize).fill(0);
  }

  private ema(oldVal: number | null, newVal: number, alpha: number): number {
    if (oldVal === null) return newVal;
    return alpha * newVal + (1.0 - alpha) * oldVal;
  }

  public update(metrics: {
    ear: number;
    mar: number;
    posture: PostureMetrics | null;
  }): DetectorResult {
    const { ear, mar, posture } = metrics;

    this.smoothEar = this.ema(this.smoothEar, ear, this.earAlpha);
    this.smoothMar = this.ema(this.smoothMar, mar, this.marAlpha);

    // 1. Blink frequency detection (sudden drop in EAR)
    if (ear > 0 && ear < 0.18 && !this.isBlinkActive) {
      this.isBlinkActive = true;
      const now = Date.now();
      // Debounce: allow maximum of 4 blinks per second
      if (now - this.lastBlinkTime > 250) {
        this.blinkHistory.push(now);
        this.lastBlinkTime = now;
      }
    } else if (ear > 0.22) {
      this.isBlinkActive = false;
    }

    // Retain only blinks within last 60 seconds
    const sixtySecondsAgo = Date.now() - 60000;
    this.blinkHistory = this.blinkHistory.filter(t => t > sixtySecondsAgo);
    const bpm = this.blinkHistory.length;

    // 2. Eye State hysteresis
    if (ear > 0) {
      if (this.eyeState !== "CLOSED") {
        if (ear < this.earClosedThreshold) {
          this.eyeState = "CLOSED";
        }
      } else {
        if (ear > this.earOpenThreshold) {
          this.eyeState = "OPEN";
        }
      }
    } else {
      this.eyeState = "UNKNOWN";
    }

    // 3. Update PERCLOS tracker
    this.eyeStateHistory[this.historyPointer] = this.eyeState === "CLOSED" ? 1 : 0;
    this.historyPointer = (this.historyPointer + 1) % this.perclosWindowSize;

    if (this.eyeState === "CLOSED") {
      this.closedEyeFrames++;
    } else {
      this.closedEyeFrames = 0;
    }

    // Yawn counter
    if (this.smoothMar > this.marYawnThreshold) {
      this.yawnFrames++;
    } else {
      this.yawnFrames = 0;
    }

    return this.evaluate(posture, bpm);
  }

  private evaluate(posture: PostureMetrics | null, bpm: number): DetectorResult {
    const closedSeconds = this.closedEyeFrames / this.fps;
    const yawnSeconds = this.yawnFrames / this.fps;
    
    const closedFramesInWindow = this.eyeStateHistory.reduce((a, b) => a + b, 0);
    const perclos = (closedFramesInWindow / this.perclosWindowSize) * 100;

    let status: DetectorResult["status"] = "NORMAL";
    let reason = "Active";

    // Rule priority matrix
    // Priority 1: Physical head collapse (Immediate Risk)
    if (posture && posture.state !== "NORMAL") {
      status = posture.state.includes("FALLEN") ? "HIGH RISK" : "WARNING";
      reason = `Posture Alert: ${posture.state}`;
    }
    // Priority 2: Extended Eye Closure / Micro-sleep
    else if (closedSeconds >= this.eyeSleepSeconds) {
      status = "HIGH RISK";
      reason = "Micro-sleep Detected";
    }
    // Priority 3: PERCLOS (Accumulated Drowsiness)
    else if (perclos > 15) {
      status = "HIGH RISK";
      reason = "Extreme Fatigue (PERCLOS)";
    }
    // Priority 4: Drowsiness / Heavy eyes
    else if (closedSeconds >= this.eyeWarningSeconds) {
      status = "WARNING";
      reason = "Fatigue Indicator";
    }
    // Priority 5: Continuous yawning
    else if (yawnSeconds > 1.2) {
      status = "WARNING";
      reason = "Yawning Alert";
    }
    // Priority 6: Signal Lost
    else if (this.eyeState === "UNKNOWN") {
      status = "NORMAL";
      reason = "Face Tracker Scanning";
    }

    return {
      status,
      reason,
      smoothEar: this.smoothEar || 0,
      smoothMar: this.smoothMar || 0,
      closedSeconds,
      yawnSeconds,
      bpm,
      perclos
    };
  }
}
