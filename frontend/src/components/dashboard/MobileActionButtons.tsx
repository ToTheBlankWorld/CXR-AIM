import React from 'react';
import { Camera, Flame } from 'lucide-react';

interface MobileActionButtonsProps {
  isCameraActive: boolean;
  isCapturingBeforeFire: boolean;
  isDetecting: boolean;
  baselineUrl: string | null | undefined;
  handleBeforeFire: () => void | Promise<void>;
  handleFire: () => void | Promise<void>;
  className?: string;
}

export default function MobileActionButtons({
  isCameraActive,
  isCapturingBeforeFire,
  isDetecting,
  baselineUrl,
  handleBeforeFire,
  handleFire,
  className = "",
}: MobileActionButtonsProps) {
  const beforeButtonBase =
    "flex flex-col justify-center items-center text-center p-6 md:p-7 rounded-xl border transition-all duration-300 relative overflow-hidden shadow-lg w-full";
  const fireButtonBase =
    "flex flex-col justify-center items-center text-center p-6 md:p-7 rounded-xl border transition-all duration-300 relative overflow-hidden shadow-lg w-full";

  return (
    <div className={`grid grid-cols-1 gap-3.5 w-full ${className}`}>
      {/* Capture Before Fire Button */}
      <button
        onClick={handleBeforeFire}
        disabled={!isCameraActive || isCapturingBeforeFire}
        className={`${beforeButtonBase} ${
          !isCameraActive
            ? "border-border-custom bg-surface-secondary text-text-disabled cursor-not-allowed opacity-75"
            : "border-info-val/30 bg-info-val/10 text-text-primary hover:bg-info-val/15 active:scale-[0.98]"
        }`}
      >
        <div className="flex flex-col items-center gap-2">
          <Camera className={`w-9 h-9 ${!isCameraActive ? "text-info-val/60" : "text-info-val"}`} />
          <span className={`text-sm md:text-base font-extrabold font-mono uppercase tracking-wider ${!isCameraActive ? "text-info-val/60" : "text-text-primary"}`}>
            {isCapturingBeforeFire ? "CAPTURING..." : "BEFORE FIRE"}
          </span>
          <span className={`text-xs md:text-sm font-mono ${!isCameraActive ? "text-text-disabled" : "text-text-secondary"}`}>
            Pristine baseline snapshot
          </span>
        </div>
      </button>

      {/* Trigger Fired Button */}
      <button
        onClick={handleFire}
        disabled={!isCameraActive || !baselineUrl || isDetecting}
        className={`${fireButtonBase} ${
          !isCameraActive || !baselineUrl
            ? "border-border-custom bg-surface-secondary text-text-disabled cursor-not-allowed opacity-75"
            : "border-error-val/30 bg-error-val/10 text-text-primary hover:bg-error-val/15 active:scale-[0.98]"
        }`}
      >
        <div className="flex flex-col items-center gap-2">
          <Flame className={`w-9 h-9 animate-pulse ${!isCameraActive || !baselineUrl ? "text-error-val/60" : "text-error-val"}`} />
          <span className={`text-sm md:text-base font-extrabold font-mono uppercase tracking-wider ${!isCameraActive || !baselineUrl ? "text-error-val/60" : "text-text-primary"}`}>
            {isDetecting ? "ANALYZING..." : "TRIGGER FIRED"}
          </span>
          <span className={`text-xs md:text-sm font-mono ${!isCameraActive || !baselineUrl ? "text-text-disabled" : "text-text-secondary"}`}>
            Localize bullet impact
          </span>
        </div>
      </button>
    </div>
  );
}
