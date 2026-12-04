"use client";

import React from "react";
import SystemStartupGate from "@/components/system/SystemStartupGate";

export default function StartupPage() {
  return (
    <SystemStartupGate standaloneMode={true}>
      <div className="p-8 text-center text-text-secondary">
        System is ready.
      </div>
    </SystemStartupGate>
  );
}
