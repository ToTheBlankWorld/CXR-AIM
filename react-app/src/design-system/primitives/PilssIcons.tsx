/**
 * Icon set — Material Design icons (rounded-ish filled) via
 * react-native-vector-icons. One import point so glyphs can be swapped
 * without touching screens.
 */
import React from 'react';
import MaterialCommunityIcons from '@react-native-vector-icons/material-design-icons';

export interface IconProps {
  size?: number;
  color?: string;
}

function make(name: string) {
  const C = ({ size = 24, color }: IconProps) => (
    <MaterialCommunityIcons name={name as never} size={size} color={color} />
  );
  return React.memo(C);
}

export const IconHome = make('home');
export const IconGps = make('crosshairs-gps');
export const IconPerson = make('account');
export const IconSettings = make('cog');
export const IconHistory = make('history');
export const IconTools = make('tools');
export const IconDevices = make('devices');
export const IconAudit = make('clipboard-check');
export const IconArrowLeft = make('arrow-left');
export const IconChevronLeft = make('chevron-left');
export const IconEye = make('eye');
export const IconEyeOff = make('eye-off');
export const IconDarkMode = make('weather-night');
export const IconLightMode = make('weather-sunny');
export const IconBrightness = make('brightness-6');
export const IconCheckCircle = make('check-circle');
export const IconError = make('alert-circle');
export const IconWarning = make('alert');
export const IconInfo = make('information');
export const IconMonitor = make('monitor');
export const IconRefresh = make('refresh');
export const IconSync = make('sync');
export const IconShield = make('shield-lock-outline');
export const IconLink = make('link-variant');
export const IconQrScan = make('qrcode-scan');
export const IconLogout = make('logout');
export const IconWifiOff = make('wifi-off');
export const IconTarget = make('target');
export const IconChart = make('chart-line');
export const IconDatabase = make('database');
export const IconClose = make('close');
export const IconShieldAlert = make('shield-alert');
export const IconCameraOff = make('camera-off');
export const IconLockReset = make('lock-reset');
export { MaterialCommunityIcons };
