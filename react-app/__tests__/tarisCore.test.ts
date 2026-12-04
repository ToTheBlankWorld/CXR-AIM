/**
 * TARIS core-logic unit tests — pure modules only (no native deps):
 * workstation address validation, error mapping, role capabilities,
 * and the strict QR pairing contract parsing helpers.
 */
import { validateHost, hostErrorText, sanitizeHostInput, parsePort, validatePort, DEFAULT_PORT } from '../src/services/workstation';
import { classifyFailure, httpStatusToErrorKind, transportError } from '../src/services/result';
import { UserRole, capabilitiesFor, hasCapability, normalizeTargetDefinition, TargetDefinitionDto } from '../src/services/models';

describe('workstation address validation', () => {
  it('accepts IPv4 and hostnames', () => {
    expect(validateHost('192.168.1.50')).toBeNull();
    expect(validateHost('range-laptop.local')).toBeNull();
  });

  it('rejects empty, bad characters and bad endings', () => {
    expect(validateHost('')).toBe('EMPTY');
    expect(validateHost('192.168.1.50!')).toBe('BAD_CHARS');
    expect(validateHost('192.168.1.50-')).toBe('BAD_ENDING');
    expect(validateHost('192.168.1.50.')).toBe('BAD_ENDING');
  });

  it('uses the exact Kotlin-parity error strings', () => {
    expect(hostErrorText('EMPTY')).toBe('Enter the workstation IP or hostname.');
    expect(hostErrorText('BAD_CHARS')).toBe('Use digits, letters, dots or hyphens only.');
    expect(hostErrorText('BAD_ENDING', '192.168.1.5-')).toBe("Address cannot end with '-'.");
  });

  it('sanitizes pasted URLs like the Kotlin sanitizeHostInput', () => {
    expect(sanitizeHostInput('http://192.168.1.50:8000/')).toBe('192.168.1.50');
    expect(sanitizeHostInput('[192.168.1.50]')).toBe('192.168.1.50');
    expect(sanitizeHostInput('  192.168.1.50  ')).toBe('192.168.1.50');
    expect(sanitizeHostInput('')).toBeNull();
  });

  it('ports: empty → default 8000, non-numeric rejected, out of range flagged', () => {
    expect(parsePort('')).toBe(DEFAULT_PORT);
    expect(parsePort('8000')).toBe(8000);
    expect(parsePort('abc')).toBeNull();
    expect(parsePort('99999')).toBe(99999); // range check happens at validatePort
    expect(validatePort(99999)).toBe('Port must be between 1 and 65535.');
    expect(validatePort(null)).toBe('Port must be a number.');
    expect(validatePort(0)).toBe('Port must be between 1 and 65535.');
  });
});

describe('error mapping', () => {
  it('maps HTTP status codes like NetworkMappers.kt', () => {
    expect(httpStatusToErrorKind(401)).toBe('UNAUTHORIZED');
    expect(httpStatusToErrorKind(403)).toBe('FORBIDDEN');
    expect(httpStatusToErrorKind(429)).toBe('SERVER_UNAVAILABLE');
    expect(httpStatusToErrorKind(500)).toBe('SERVER_UNAVAILABLE');
    expect(httpStatusToErrorKind(404)).toBe('HTTP_ERROR');
  });

  it('classifies 403 + "Device revoked" body as DEVICE_REVOKED', () => {
    expect(classifyFailure('FORBIDDEN', 'Device revoked by admin')).toBe('DEVICE_REVOKED');
    expect(classifyFailure('FORBIDDEN', 'Device limit reached')).toBe('FORBIDDEN');
    expect(classifyFailure('UNAUTHORIZED')).toBe('UNAUTHORIZED');
  });

  it('maps transport errors to the right kinds', () => {
    expect(transportError(new Error('timeout'))).toBe('CONNECTION_TIMEOUT');
    expect(transportError(new Error('Network request failed'))).toBe('NETWORK_UNREACHABLE');
    expect(transportError(new Error('unexpected token in JSON'))).toBe('MALFORMED_RESPONSE');
  });
});

describe('target definition normalization', () => {
  it('fills collections the workstation JSON omits (regression: target visualizer crash)', () => {
    // Every shipped target file omits `polygon_regions`; figure_eleven.json
    // also omits `bullseyes`. Rendering used to throw
    // "Cannot read property 'map' of undefined".
    const raw = { name: 'figure 11', width_mm: 210, height_mm: 296 } as unknown as TargetDefinitionDto;
    const def = normalizeTargetDefinition(raw);
    expect(def.polygon_regions).toEqual([]);
    expect(def.scoring_regions).toEqual([]);
    expect(def.bullseyes).toEqual([]);
    expect(def.width_mm).toBe(210);
  });

  it('keeps real regions and defaults a bullseye without rings', () => {
    const raw = {
      name: 'figure 11',
      width_mm: 210,
      height_mm: 296,
      scoring_regions: [{ id: 1, name: 'Zone 1', value: 5, x_min_mm: 1, y_min_mm: 2, x_max_mm: 3, y_max_mm: 4 }],
      bullseyes: [{ id: 1, center_x_mm: 10, center_y_mm: 10 }],
      polygon_regions: [{ id: 1, value: 5, polygon_mm: [[0, 0], [1, 0], [1, 1]] }],
    } as unknown as TargetDefinitionDto;
    const def = normalizeTargetDefinition(raw);
    expect(def.scoring_regions).toHaveLength(1);
    expect(def.polygon_regions[0].polygon_mm).toHaveLength(3);
    expect(def.bullseyes[0].rings).toEqual([]);
  });
});

describe('role capabilities (UX gating only)', () => {
  it('base roles get live/profile/settings', () => {
    const shooter = capabilitiesFor(UserRole.SHOOTER);
    expect(hasCapability(UserRole.SHOOTER, 'VIEW_LIVE_SESSION' as never)).toBe(true);
    expect(shooter.length).toBe(3);
  });

  it('developer adds devices + audit, technician adds tools', () => {
    expect(hasCapability(UserRole.DEVELOPER, 'VIEW_DEVICES' as never)).toBe(true);
    expect(hasCapability(UserRole.DEVELOPER, 'VIEW_AUDIT' as never)).toBe(true);
    expect(hasCapability(UserRole.DEVELOPER, 'VIEW_TECHNICIAN_TOOLS' as never)).toBe(false);
    expect(hasCapability(UserRole.TECHNICIAN, 'VIEW_TECHNICIAN_TOOLS' as never)).toBe(true);
    expect(hasCapability(UserRole.DEVELOPER, 'VIEW_DEVICES' as never)).toBe(true);
  });

  it('unknown role is restricted to base', () => {
    expect(capabilitiesFor(null).length).toBe(3);
    expect(hasCapability(null, 'VIEW_DEVICES' as never)).toBe(false);
  });
});
