import { ThreeEvent } from '@react-three/fiber';
import { Vector3 } from 'three';

interface OrbitControlsLike {
  enabled?: boolean;
  target?: Vector3;
  update?: () => void;
}

interface PointerCaptureTarget {
  setPointerCapture?: (pointerId: number) => void;
  releasePointerCapture?: (pointerId: number) => void;
}

export function setControlsEnabled(controls: unknown, enabled: boolean): void {
  if (controls && typeof controls === 'object' && 'enabled' in controls) {
    (controls as OrbitControlsLike).enabled = enabled;
  }
}

export function updateControlsTarget(controls: unknown, x: number, y: number, z: number): void {
  if (controls && typeof controls === 'object' && 'target' in controls) {
    const orbit = controls as OrbitControlsLike;
    if (orbit.target) {
      orbit.target.set(x, y, z);
      orbit.update?.();
    }
  }
}

export function capturePointer(e: ThreeEvent<PointerEvent>): void {
  (e.target as unknown as PointerCaptureTarget | null)?.setPointerCapture?.(e.pointerId);
}

export function releasePointer(e: ThreeEvent<PointerEvent>): void {
  (e.target as unknown as PointerCaptureTarget | null)?.releasePointerCapture?.(e.pointerId);
}
