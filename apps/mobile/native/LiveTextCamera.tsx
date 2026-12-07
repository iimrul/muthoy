// native/LiveTextCamera.tsx — frame-processor OCR for the live strip scanner
// (founder-approved 2026-11-21). react-native-vision-camera 5 hands every live
// camera frame to ML Kit (react-native-vision-camera-ocr-plus) on a native
// background thread. No photo is taken, JPEG-encoded, written, read back and
// deleted per frame — the cost the expo-camera capture loop
// (ScannerCamera.captureFrameAsync) pays on every reading.
//
// This is the ONLY file that touches that stack (DEVELOPMENT_RULES.md: native
// modules live in native/). A build made before the stack was added has no
// Nitro host module, so the packages are required lazily behind a guard and
// isLiveTextCameraAvailable() reports false there; the scanner then keeps the
// capture loop. VisionCamera 5 has no barcode output on Android, so a scanner
// that needs barcodes keeps the expo-camera path as well.

import {
  type ComponentType,
  type Ref,
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { type LayoutChangeEvent, Platform, StyleSheet, TurboModuleRegistry, View } from "react-native";
import type { CameraPermissionState } from "../domain/cameraPermissionState";
import { liveTextResultKey, toOcrTextLines, uprightFrameSize, type LiveTextResult } from "../domain/liveTextFrame";
import { readingInsideGuide, type ViewBox, type ViewSize } from "../domain/scanGuide";
import type { OcrTextLine } from "../domain/stripMatcher";
import { useScannerPermission } from "./useScannerPermission";

interface NativeFrame {
  orientation?: string;
  /** The sensor buffer's size; 0 once the frame is disposed. */
  width: number;
  height: number;
  getNativeBuffer: () => { pointer: bigint; release: () => void };
  dispose: () => void;
}
interface TextRecognizer {
  scanFrame: (pointer: bigint, orientation: string) => LiveTextResult | undefined;
}
interface Synchronizable<T> {
  getDirty: () => T;
  setBlocking: (value: T) => void;
}
interface FrameCameraProps {
  style: object;
  device: "back";
  isActive: boolean;
  outputs: unknown[];
  onError: (error: Error) => void;
}
interface FrameOcrStack {
  Camera: ComponentType<FrameCameraProps>;
  useFrameOutput: (options: { onFrame: (frame: NativeFrame) => void; pixelFormat: string }) => unknown;
  useTextRecognition: (options: typeof RECOGNITION_OPTIONS) => { recognizer: TextRecognizer };
  createSynchronizable: (value: string) => Synchronizable<string>;
  scheduleOnRN: (
    callback: (lines: OcrTextLine[] | null, frameAspect: number) => void,
    lines: OcrTextLine[] | null,
    frameAspect: number,
  ) => void;
}

// frameSkipThreshold 1: a new recognition starts on the first frame after the
// previous one finished, so a strip is read as soon as ML Kit is free. Latin
// only — the non-Latin and translation models are left out of the build by the
// ocr-plus config plugin (app.config.js).
const RECOGNITION_OPTIONS = { language: "latin", frameSkipThreshold: 1, useLightweightMode: true } as const;
// ocr-plus reads Android frames as RGBA hardware buffers and iOS frames as YUV.
const PIXEL_FORMAT = Platform.OS === "android" ? "rgb" : "yuv";

let cachedStack: FrameOcrStack | null | undefined;

function loadFrameOcrStack(): FrameOcrStack | null {
  if (cachedStack !== undefined) return cachedStack;
  cachedStack = null;
  // Requiring the packages in a build without the native side would throw while
  // they create their native objects — check for the host module first.
  if (TurboModuleRegistry.get("NitroModules") == null) return cachedStack;
  try {
    /* eslint-disable @typescript-eslint/no-require-imports -- lazy: absent in older builds */
    const visionCamera = require("react-native-vision-camera");
    const ocrPlus = require("react-native-vision-camera-ocr-plus");
    const worklets = require("react-native-worklets");
    /* eslint-enable @typescript-eslint/no-require-imports */
    cachedStack = {
      Camera: visionCamera.Camera,
      useFrameOutput: visionCamera.useFrameOutput,
      useTextRecognition: ocrPlus.useTextRecognition,
      createSynchronizable: worklets.createSynchronizable,
      scheduleOnRN: worklets.scheduleOnRN,
    };
  } catch {
    cachedStack = null;
  }
  return cachedStack;
}

/** True only in builds that contain the frame-processor OCR stack. */
export function isLiveTextCameraAvailable(): boolean {
  return loadFrameOcrStack() !== null;
}

export interface LiveTextCameraHandle {
  requestPermission: () => Promise<boolean>;
}

export interface LiveTextCameraProps {
  isActive: boolean;
  /** One NEW reading (repeats are filtered out); null when recognition failed. */
  onLines: (lines: OcrTextLine[] | null) => void;
  onPermissionStateChange: (state: CameraPermissionState) => void;
  /**
   * The guide frame drawn over the camera, in this camera view's coordinates.
   * When given, only lines shown inside it reach onLines (domain/scanGuide.ts);
   * null means "not measured yet", and readings wait for it.
   */
  guide?: ViewBox | null;
  ref?: Ref<LiveTextCameraHandle>;
}

export function LiveTextCamera({ isActive, onLines, onPermissionStateChange, guide, ref }: LiveTextCameraProps) {
  const [hasMountError, setHasMountError] = useState(false);
  const { isGranted, requestPermission } = useScannerPermission(onPermissionStateChange, hasMountError);
  const handleError = useCallback(() => setHasMountError(true), []);

  useImperativeHandle(ref, () => ({ requestPermission }), [requestPermission]);

  const stack = loadFrameOcrStack();
  if (!stack || !isGranted || hasMountError) return null;
  return <FrameOcrCamera stack={stack} isActive={isActive} guide={guide} onLines={onLines} onError={handleError} />;
}

interface FrameOcrCameraProps {
  stack: FrameOcrStack;
  isActive: boolean;
  guide: ViewBox | null | undefined;
  onLines: (lines: OcrTextLine[] | null) => void;
  onError: (error: Error) => void;
}

function FrameOcrCamera({ stack, isActive, guide, onLines, onError }: FrameOcrCameraProps) {
  const { Camera, useFrameOutput, useTextRecognition, createSynchronizable, scheduleOnRN } = stack;
  const { recognizer } = useTextRecognition(RECOGNITION_OPTIONS);
  // Written only by the frame worklet, so its unlocked read is exact.
  const lastKey = useMemo(() => createSynchronizable(""), [createSynchronizable]);
  // Read on the JS thread when a reading arrives; kept current without
  // re-creating the frame worklet on every layout change.
  const guideRef = useRef(guide);
  const viewRef = useRef<ViewSize | null>(null);
  useLayoutEffect(() => {
    guideRef.current = guide;
  }, [guide]);
  const handleLayout = useCallback((event: LayoutChangeEvent) => {
    const { width, height } = event.nativeEvent.layout;
    viewRef.current = { width, height };
  }, []);

  /** JS thread: keep only what the guide frame shows; drop the reading while it is unplaced. */
  const handleReading = useCallback(
    (lines: OcrTextLine[] | null, frameAspect: number) => {
      const inside = readingInsideGuide(lines, frameAspect, viewRef.current, guideRef.current);
      if (inside !== undefined) onLines(inside);
    },
    [onLines],
  );

  // Runs on the camera's frame thread for EVERY frame: never blocks (scanFrame
  // returns the last completed result and queues the next one natively), always
  // disposes the frame, and wakes the JS thread only for a new reading.
  const onFrame = useCallback(
    (frame: NativeFrame) => {
      "worklet";
      // Read before dispose(): a disposed frame reports a size of 0.
      const size = uprightFrameSize(frame.width, frame.height, frame.orientation);
      const frameAspect = size.height > 0 ? size.width / size.height : 0;
      let result: LiveTextResult | undefined;
      let hasFailed = false;
      try {
        const buffer = frame.getNativeBuffer();
        try {
          result = recognizer.scanFrame(buffer.pointer, frame.orientation ?? "unknown");
        } finally {
          buffer.release();
        }
      } catch {
        hasFailed = true;
      } finally {
        frame.dispose();
      }
      if (hasFailed) {
        scheduleOnRN(handleReading, null, frameAspect);
        return;
      }
      const reading = result ?? { resultText: "", blocks: [] };
      const key = liveTextResultKey(reading, Date.now());
      if (key === lastKey.getDirty()) return;
      lastKey.setBlocking(key);
      scheduleOnRN(handleReading, toOcrTextLines(reading, size), frameAspect);
    },
    [recognizer, lastKey, scheduleOnRN, handleReading],
  );

  const frameOutput = useFrameOutput({ onFrame, pixelFormat: PIXEL_FORMAT });

  return (
    <View style={styles.fill} onLayout={handleLayout}>
      <Camera style={styles.fill} device="back" isActive={isActive} outputs={[frameOutput]} onError={onError} />
    </View>
  );
}

const styles = StyleSheet.create({ fill: { flex: 1 } });
