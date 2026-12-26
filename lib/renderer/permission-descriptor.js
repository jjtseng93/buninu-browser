import {encodingString} from './encoding-string.js';

// PermissionDescriptor's required enum member, including the names supported
// by Chromium's permissions/permission_descriptor.idl. Validity of a name is
// separate from the permission's current state or hardware availability.
const names = new Set([
  'geolocation', 'notifications', 'push', 'midi', 'camera', 'microphone',
  'background-fetch', 'background-sync', 'persistent-storage',
  'ambient-light-sensor', 'accelerometer', 'gyroscope', 'magnetometer',
  'screen-wake-lock', 'nfc', 'display-capture', 'clipboard-read',
  'clipboard-write', 'payment-handler', 'idle-detection',
  'periodic-background-sync', 'system-wake-lock', 'storage-access',
  'window-management', 'local-fonts', 'top-level-storage-access',
  'captured-surface-control', 'speaker-selection', 'keyboard-lock',
  'pointer-lock', 'fullscreen', 'web-app-installation',
  'local-network-access', 'local-network', 'loopback-network',
  'geolocation-approximate',
]);

export function permissionName(descriptor, typeError = message => new TypeError(message)) {
  if (descriptor === null || !['object', 'function'].includes(typeof descriptor)) {
    throw typeError('PermissionDescriptor must be a dictionary.');
  }
  // Dictionary getters and enum conversion are observable: read only once
  // and use a string hint. Web IDL DOMString conversion rejects symbols.
  const value = descriptor.name;
  if (value === undefined) throw typeError('PermissionDescriptor.name is required.');
  const name = encodingString(value, (_kind, message) => typeError(message));
  if (!names.has(name)) throw typeError(`Invalid PermissionName: ${name}`);
  if (name === 'fullscreen' && !descriptor.allowWithoutGesture)
    throw typeError('Fullscreen permission requires allowWithoutGesture');
  return name;
}
