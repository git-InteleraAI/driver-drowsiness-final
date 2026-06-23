import React, { useRef, useEffect, useState } from 'react';
import { LANDMARK_INDICES, extractPoints, computeEAR, computeMAR, computePostureMetrics } from '../engine/processor';
import { StabilityMonitor } from '../engine/monitor';
import { motion, AnimatePresence } from 'framer-motion';
import { RefreshCw } from 'lucide-react';

// ─────────────────────────────────────────────────────────────────────────────
// computeBrightness
//
// Computes the average perceived luminance of the current video frame.
// Uses ITU-R BT.601 luma coefficients — same as Python frame_preprocessor.py.
// Samples on a tiny 80×45 canvas for speed.
// Returns a value in [0, 255].
// ─────────────────────────────────────────────────────────────────────────────
function computeBrightness(video, samplingCanvas) {
  if (!video || video.readyState < 2) return 128;
  const W = samplingCanvas.width;   // 80
  const H = samplingCanvas.height;  // 45
  const ctx = samplingCanvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(video, 0, 0, W, H);
  const { data } = ctx.getImageData(0, 0, W, H);
  let total = 0;
  for (let i = 0; i < data.length; i += 4) {
    total += 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
  }
  return total / (W * H);
}

// ─────────────────────────────────────────────────────────────────────────────
// buildCLAHELUT
//
// Builds a per-pixel remapping table (LUT) using a global histogram
// equalization with clip limiting — a simplified (single-tile) version of the
// CLAHE algorithm used in Python's frame_preprocessor.py (cv2.createCLAHE).
//
// Why: MediaPipe was trained on bright, well-lit RGB images. Dark frames lack
// contrast, so landmarks become unreliable. CLAHE redistributes the histogram
// so the full [0–255] range is used, dramatically improving MediaPipe accuracy
// in low-light / night conditions.
//
// @param data        Uint8ClampedArray of RGBA pixels
// @param pixelCount  Total number of pixels
// @param clipLimit   Clip factor (3.0 matches Python default clipLimit=2.0-3.0)
// @returns Uint8Array[256]  LUT mapping old luma value → enhanced value
// ─────────────────────────────────────────────────────────────────────────────
function buildCLAHELUT(data, pixelCount, clipLimit = 3.0) {
  // 1. Build luminance histogram from the frame
  const hist = new Int32Array(256);
  for (let i = 0; i < data.length; i += 4) {
    // Fast integer ITU-R BT.601: (77*R + 150*G + 29*B) >> 8
    const luma = (77 * data[i] + 150 * data[i + 1] + 29 * data[i + 2]) >> 8;
    hist[luma]++;
  }

  // 2. Clip the histogram at clipThreshold (prevents over-brightening of
  //    already-bright areas — this is what makes CLAHE better than plain HE)
  const clipThreshold = Math.round(clipLimit * pixelCount / 256);
  let clippedTotal = 0;
  for (let i = 0; i < 256; i++) {
    if (hist[i] > clipThreshold) {
      clippedTotal += hist[i] - clipThreshold;
      hist[i] = clipThreshold;
    }
  }

  // 3. Redistribute clipped pixels uniformly across all bins
  const redistPerBin = Math.floor(clippedTotal / 256);
  const remainder    = clippedTotal % 256;
  for (let i = 0; i < 256; i++) {
    hist[i] += redistPerBin;
    if (i < remainder) hist[i]++;
  }

  // 4. Build the equalization LUT from the cumulative distribution function (CDF)
  const lut = new Uint8Array(256);
  let cdf    = 0;
  let cdfMin = -1;
  for (let i = 0; i < 256; i++) {
    cdf += hist[i];
    if (cdfMin < 0 && hist[i] > 0) cdfMin = cdf;
    lut[i] = Math.round(((cdf - cdfMin) / Math.max(pixelCount - cdfMin, 1)) * 255);
  }
  return lut;
}

// ─────────────────────────────────────────────────────────────────────────────
// processFrame
//
// Draws the current video frame to `frameCanvas` (640×480) and applies:
//
//  1. CLAHE enhancement  — when brightness < LOW_LIGHT_THRESHOLD (55)
//     Boosts contrast before sending to MediaPipe so it can still detect
//     landmarks reliably in dark/night conditions.
//
//  2. Real grayscale conversion — when colorMode === 'GRAY'
//     Converts pixels to ITU-R BT.601 luma, then sets R=G=B=luma.
//     This is a true pixel-level conversion (not CSS), designed for
//     IR cameras that output grayscale natively — MediaPipe gets the
//     real IR image rather than a CSS-filtered display trick.
//
// Returns the processed canvas element to be sent to MediaPipe.
// ─────────────────────────────────────────────────────────────────────────────
const LOW_LIGHT_THRESHOLD = 55;

function processFrame(video, frameCanvas, colorMode, brightness) {
  const W = frameCanvas.width;   // 640
  const H = frameCanvas.height;  // 480
  const ctx = frameCanvas.getContext('2d', { willReadFrequently: true });

  // Draw raw video frame onto processing canvas
  ctx.drawImage(video, 0, 0, W, H);

  const isLowLight = brightness < LOW_LIGHT_THRESHOLD;
  const isGray     = colorMode === 'GRAY';

  // If no processing needed, return canvas as-is (RGB good light → fastest path)
  if (!isLowLight && !isGray) return frameCanvas;

  const imageData  = ctx.getImageData(0, 0, W, H);
  const data       = imageData.data;
  const pixelCount = W * H;

  // Build CLAHE LUT once per dark frame (O(256) operation, negligible cost)
  let claheTable = null;
  if (isLowLight) {
    claheTable = buildCLAHELUT(data, pixelCount);
  }

  // Apply transformations pixel by pixel
  for (let i = 0; i < data.length; i += 4) {
    let r = data[i];
    let g = data[i + 1];
    let b = data[i + 2];

    // ── CLAHE enhancement (low light only) ──────────────────────────────────
    // Apply the equalization LUT to each channel independently.
    // Deriving the LUT from luminance and applying to R,G,B preserves
    // the original hue ratios while uniformly boosting contrast.
    if (claheTable) {
      r = claheTable[r];
      g = claheTable[g];
      b = claheTable[b];
    }

    // ── Real grayscale conversion (IR camera mode) ───────────────────────────
    // ITU-R BT.601 luma weighting — same formula as Python's cv2 grayscale.
    // Setting R=G=B=luma gives MediaPipe a true grayscale image, which is
    // what an IR camera would naturally output.
    if (isGray) {
      const luma = Math.round(0.299 * r + 0.587 * g + 0.114 * b);
      r = g = b = luma;
    }

    data[i]     = r;
    data[i + 1] = g;
    data[i + 2] = b;
    // Alpha channel (data[i + 3]) is left unchanged
  }

  ctx.putImageData(imageData, 0, 0);
  return frameCanvas;
}

// ─────────────────────────────────────────────────────────────────────────────
// Scanner Component
// ─────────────────────────────────────────────────────────────────────────────
const Scanner = ({ onMetricsUpdate, colorMode = 'RGB' }) => {
  const videoRef   = useRef(null);
  const canvasRef  = useRef(null); // Visible HUD overlay canvas

  // Hidden canvases — never mounted to DOM
  const samplingCanvasRef = useRef(null); // 80×45  — fast brightness sampling
  const frameCanvasRef    = useRef(null); // 640×480 — full-res frame processing for MediaPipe

  // Refs for values needed inside MediaPipe closures
  const brightnessRef  = useRef(128);
  const colorModeRef   = useRef(colorMode);

  const monitorRef = useRef(new StabilityMonitor({ fps: 30 }));
  const [isLoaded, setIsLoaded] = useState(false);

  // Keep colorModeRef in sync when prop changes (closure safety)
  useEffect(() => {
    colorModeRef.current = colorMode;
  }, [colorMode]);

  // Stable callback ref — prevents stale closure in MediaPipe callbacks
  const metricsCallback = useRef(onMetricsUpdate);
  useEffect(() => {
    metricsCallback.current = onMetricsUpdate;
  }, [onMetricsUpdate]);

  // Create hidden processing canvases on mount
  useEffect(() => {
    const sampCanvas = document.createElement('canvas');
    sampCanvas.width = 80;
    sampCanvas.height = 45;
    samplingCanvasRef.current = sampCanvas;

    const procCanvas = document.createElement('canvas');
    procCanvas.width = 640;
    procCanvas.height = 480;
    frameCanvasRef.current = procCanvas;
  }, []);

  useEffect(() => {
    const FaceMesh = window.FaceMesh;
    const Pose     = window.Pose;
    const Camera   = window.Camera;

    if (!FaceMesh || !Pose || !Camera) return;

    const faceMesh = new FaceMesh({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/face_mesh/${file}`,
    });

    const pose = new Pose({
      locateFile: (file) => `https://cdn.jsdelivr.net/npm/@mediapipe/pose/${file}`,
    });

    faceMesh.setOptions({
      maxNumFaces:            1,
      refineLandmarks:        false,
      minDetectionConfidence: 0.5,
      minTrackingConfidence:  0.5,
    });

    pose.setOptions({
      modelComplexity:        0,
      smoothLandmarks:        true,
      minDetectionConfidence: 0.5,
      minTrackingConfidence:  0.5,
    });

    let latestPoseLandmarks = null;
    let frameCount = 0;

    pose.onResults((results) => {
      latestPoseLandmarks = results.poseLandmarks;
    });

    faceMesh.onResults((results) => {
      if (!canvasRef.current || !videoRef.current) return;

      const canvasCtx = canvasRef.current.getContext('2d');
      canvasCtx.clearRect(0, 0, canvasRef.current.width, canvasRef.current.height);

      // Brightness was computed in onFrame (before MediaPipe call) and stored in ref
      const brightness = brightnessRef.current;

      let finalMetrics = {
        ear: 0, mar: 0, posture: null,
        status: 'NO FACE', reason: 'Scanning...', bpm: 0,
        perclos: 0, brightness,
      };

      if (results.multiFaceLandmarks && results.multiFaceLandmarks.length > 0) {
        const landmarks = results.multiFaceLandmarks[0];
        const leftEye   = extractPoints(landmarks, LANDMARK_INDICES.LEFT_EYE);
        const rightEye  = extractPoints(landmarks, LANDMARK_INDICES.RIGHT_EYE);
        const mouth     = extractPoints(landmarks, LANDMARK_INDICES.MOUTH);

        const ear     = (computeEAR(leftEye) + computeEAR(rightEye)) / 2.0;
        const mar     = computeMAR(mouth);
        const posture = computePostureMetrics(latestPoseLandmarks);

        const monitorResult = monitorRef.current.update({ ear, mar, posture, brightness });

        finalMetrics = {
          ear, mar, posture, brightness,
          status:            monitorResult.status,
          reason:            monitorResult.reason,
          bpm:               monitorResult.bpm,
          perclos:           monitorResult.perclos,
          recentYawns:       monitorResult.recentYawns,
          closedEyeDuration: monitorResult.closedEyeDuration,
          eyeState:          monitorResult.eyeState,
          mouthState:        monitorResult.mouthState,
          timestamp:         Date.now(),
        };

        drawMinimalHUD(canvasCtx, landmarks, latestPoseLandmarks);
        if (!isLoaded) setIsLoaded(true);

      } else {
        // No face detected — posture-only path
        const posture = computePostureMetrics(latestPoseLandmarks);

        if (posture && posture.state !== 'NORMAL') {
          const monitorResult = monitorRef.current.update({ ear: 0, mar: 0, posture, brightness });
          finalMetrics = {
            ear: 0, mar: 0, posture, brightness,
            status:      monitorResult.status,
            reason:      monitorResult.reason,
            bpm:         monitorResult.bpm || 0,
            perclos:     monitorResult.perclos || 0,
            recentYawns: monitorResult.recentYawns || 0,
            timestamp:   Date.now(),
          };
        } else {
          // Pure no-face frame — still tick the monitor's grace period counter
          const monitorResult = monitorRef.current.update({ ear: 0, mar: 0, posture: null, brightness });
          finalMetrics = {
            ear: 0, mar: 0, posture: null, brightness,
            status:      monitorResult.status,
            reason:      monitorResult.reason,
            bpm:         0,
            perclos:     monitorResult.perclos || 0,
            recentYawns: 0,
            timestamp:   Date.now(),
          };
        }
      }

      metricsCallback.current(finalMetrics);
    });

    let isActive = true;

    const camera = new Camera(videoRef.current, {
      onFrame: async () => {
        if (!isActive || !videoRef.current || videoRef.current.readyState < 2) return;
        frameCount++;

        try {
          // ── Step 1: Compute brightness from the RAW (unprocessed) video frame ──
          // Must happen BEFORE processing so we know if CLAHE is needed.
          const brightness = computeBrightness(videoRef.current, samplingCanvasRef.current);
          brightnessRef.current = brightness; // store for use in onResults callback

          // ── Step 2: Process the frame ────────────────────────────────────────
          // Applies CLAHE enhancement (if dark) and/or real grayscale conversion
          // (if IR camera mode). Returns a canvas with the processed pixels.
          const processedCanvas = processFrame(
            videoRef.current,
            frameCanvasRef.current,
            colorModeRef.current,
            brightness
          );

          // ── Step 3: Send PROCESSED frame to MediaPipe ────────────────────────
          // MediaPipe now sees CLAHE-enhanced / real-grayscale pixels instead of
          // the raw dark/color feed — dramatically improving detection in low light
          // and on IR cameras.
          await faceMesh.send({ image: processedCanvas });

          // Pose runs every 6th frame to save CPU
          if (isActive && frameCount % 6 === 0) {
            await pose.send({ image: processedCanvas });
          }
        } catch (e) {
          if (isActive) console.error('Vision Process Error:', e);
        }
      },
      width:  640,
      height: 480,
    });
    camera.start();

    return () => {
      isActive = false;
      camera.stop();
      faceMesh.close();
      pose.close();
    };
  }, []);

  // ─────────────────────────────────────────────────────────────────────────
  // HUD drawing helpers
  // ─────────────────────────────────────────────────────────────────────────
  const drawSensingFrame = (ctx) => {
    const size    = 30;
    const padding = 20;
    const width   = ctx.canvas.width;
    const height  = ctx.canvas.height;

    ctx.strokeStyle = '#c4874a';
    ctx.lineWidth   = 1;
    ctx.globalAlpha = 0.4;

    ctx.beginPath(); ctx.moveTo(padding, padding + size); ctx.lineTo(padding, padding); ctx.lineTo(padding + size, padding); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(width - padding - size, padding); ctx.lineTo(width - padding, padding); ctx.lineTo(width - padding, padding + size); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(padding, height - padding - size); ctx.lineTo(padding, height - padding); ctx.lineTo(padding + size, height - padding); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(width - padding - size, height - padding); ctx.lineTo(width - padding, height - padding); ctx.lineTo(width - padding, height - padding - size); ctx.stroke();

    ctx.globalAlpha = 1.0;
  };

  const drawMinimalHUD = (ctx, face, pose) => {
    drawSensingFrame(ctx);

    ctx.save();
    ctx.scale(-1, 1);
    ctx.translate(-ctx.canvas.width, 0);
    ctx.fillStyle   = '#64748b';
    ctx.globalAlpha = 0.6;
    ctx.font        = '700 8px DM Sans, sans-serif';

    const drawPoint = (p, label) => {
      if (!p) return;
      const x = p.x * ctx.canvas.width;
      const y = p.y * ctx.canvas.height;
      ctx.beginPath(); ctx.arc(x, y, 2, 0, 2 * Math.PI); ctx.fill();
      ctx.save();
      ctx.scale(-1, 1);
      const isLeft  = label.toLowerCase().includes('left');
      ctx.textAlign = isLeft ? 'right' : 'left';
      ctx.fillText(label.toUpperCase(), -x + (isLeft ? -8 : 8), y + 3);
      ctx.restore();
    };

    if (face) { drawPoint(face[33], 'Eye.R'); drawPoint(face[263], 'Eye.L'); }
    if (pose) { drawPoint(pose[11], 'Shoulder.L'); drawPoint(pose[12], 'Shoulder.R'); }
    ctx.restore();
  };

  return (
    <div className="relative w-full h-full bg-surface-muted flex items-center justify-center">
      {/*
        The video element shows the raw camera feed.
        In GRAY mode, CSS grayscale is applied for the user's display experience.
        MediaPipe receives REAL pixel-processed grayscale (via frameCanvasRef) —
        not this CSS filter — so detection is accurate for IR cameras.
      */}
      <video
        ref={videoRef}
        className="w-full h-full object-cover scale-x-[-1] opacity-100 transition-all duration-300"
        style={{ filter: colorMode === 'GRAY' ? 'grayscale(1)' : 'none' }}
        autoPlay
        muted
      />
      <canvas
        ref={canvasRef}
        className="absolute top-0 left-0 w-full h-full pointer-events-none"
        width={640}
        height={480}
      />

      {!isLoaded && (
        <div className="absolute inset-0 bg-[#0f0e0d]/80 backdrop-blur-md flex items-center justify-center">
          <RefreshCw className="w-6 h-6 text-[#c4874a] animate-spin" />
        </div>
      )}
    </div>
  );
};

export default Scanner;
